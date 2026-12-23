use std::cell::Cell;
use std::ffi::c_void;
use std::path::{Path, PathBuf};

use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::{Bool, ProtocolObject};
use objc2::{
    define_class, msg_send, sel, AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob, NSPrintingPaginationMode,
    NSWindow,
};
use objc2_foundation::{NSDictionary, NSObject, NSPoint, NSSize, NSString, NSURL};
use objc2_pdf_kit::{PDFDestination, PDFDocument, PDFOutline};
use objc2_web_kit::WKWebView;
use serde::Deserialize;
use tauri::webview::PlatformWebview;
use tauri::WebviewWindow;
use tokio::sync::{oneshot, Mutex};

use super::{margins_inches, page_size_inches, PdfExportOptions};

static CAPTURE: Mutex<()> = Mutex::const_new(());

type PrintResult = oneshot::Sender<Result<(), String>>;

#[derive(Debug, Clone, Deserialize)]
pub(super) struct BookmarkOutline {
    token: String,
    entries: Vec<BookmarkEntry>,
}

#[derive(Debug, Clone, Deserialize)]
struct BookmarkEntry {
    level: u8,
    title: String,
}

struct PrintCompletion {
    result: Cell<Option<PrintResult>>,
    operation: Retained<NSPrintOperation>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = PrintCompletion]
    struct MyMarkPdfPrintDelegate;

    impl MyMarkPdfPrintDelegate {
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn completed(&self, _operation: &NSPrintOperation, success: Bool, context: *mut c_void) {
            // AppKit's callback returns the retained delegate given to the print operation.
            let _delegate = unsafe { Retained::from_raw(context.cast::<Self>()) };
            if let Some(result) = self.ivars().result.take() {
                let _ = result.send(if success.as_bool() {
                    Ok(())
                } else {
                    Err("macOS could not render the PDF".into())
                });
            }
        }
    }
);

pub(super) async fn export_pdf(
    window: &WebviewWindow,
    output_path: &str,
    mut options: PdfExportOptions,
) -> Result<(), String> {
    let _capture = CAPTURE.lock().await;
    let destination = PathBuf::from(output_path);
    let parent = destination
        .parent()
        .ok_or("Missing PDF destination folder")?;
    let staging = tempfile::Builder::new()
        .prefix(".mymark-pdf-")
        .tempdir_in(parent)
        .map_err(|error| error.to_string())?;
    let staged_pdf = staging.path().join("export.pdf");
    let bookmark_outline = options.bookmark_outline.take();
    let native_path = staged_pdf.clone();
    let (result, finished) = oneshot::channel();
    window
        .with_webview(move |view| start_print(view, &native_path, options, result))
        .map_err(|error| error.to_string())?;
    finished
        .await
        .map_err(|_| "macOS did not finish the PDF export".to_string())??;

    // The selected file stays intact if native rendering or export validation fails.
    tokio::task::spawn_blocking(move || {
        let staged_pdf = if let Some(outline) = bookmark_outline {
            let outlined_pdf = staging.path().join("outlined.pdf");
            autoreleasepool(|_| apply_bookmarks(&staged_pdf, &outlined_pdf, outline))?;
            outlined_pdf
        } else {
            staged_pdf
        };
        let metadata = std::fs::metadata(&staged_pdf).map_err(|error| error.to_string())?;
        if metadata.len() == 0 {
            return Err("macOS produced an empty PDF".to_string());
        }
        std::fs::rename(staged_pdf, destination).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn apply_bookmarks(
    capture: &Path,
    destination: &Path,
    outline: BookmarkOutline,
) -> Result<(), String> {
    let token = uuid::Uuid::parse_str(&outline.token).map_err(|error| error.to_string())?;
    let captured = unsafe { PDFDocument::initWithURL(PDFDocument::alloc(), &file_url(capture)) }
        .ok_or("Could not open the captured PDF to add bookmarks")?;
    // PDFKit's writer drops new outlines when writing the original WebKit document.
    let document = unsafe { PDFDocument::new() };
    unsafe { document.setDocumentAttributes(captured.documentAttributes().as_deref()) };
    let prefix = format!("https://mymark.invalid/pdf-bookmark/{token}/");
    let mut targets = vec![None; outline.entries.len()];
    for page_index in 0..unsafe { captured.pageCount() } {
        let page = unsafe { captured.pageAtIndex(page_index) }
            .ok_or("Could not read a captured PDF page")?;
        unsafe { document.insertPage_atIndex(&page, page_index) };
        let annotations = unsafe { page.annotations() };
        for annotation in annotations.to_vec() {
            let Some(url) = (unsafe { annotation.URL() }).and_then(|value| value.absoluteString())
            else {
                continue;
            };
            let url = url.to_string();
            let Some(index) = url.strip_prefix(&prefix) else {
                continue;
            };
            if let Ok(index) = index.parse::<usize>() {
                if let Some(target) = targets.get_mut(index) {
                    let bounds = unsafe { annotation.bounds() };
                    target.get_or_insert_with(|| {
                        let point =
                            NSPoint::new(bounds.origin.x, bounds.origin.y + bounds.size.height);
                        unsafe {
                            PDFDestination::initWithPage_atPoint(
                                PDFDestination::alloc(),
                                &page,
                                point,
                            )
                        }
                    });
                }
            }
            unsafe { page.removeAnnotation(&annotation) };
        }
    }

    let root = unsafe { PDFOutline::new() };
    let mut ancestors = vec![(0, root.clone())];
    for (entry, target) in outline.entries.into_iter().zip(targets) {
        let Some(target) = target else { continue };
        if !(1..=6).contains(&entry.level) {
            continue;
        }
        while ancestors
            .last()
            .is_some_and(|(level, _)| *level >= entry.level)
        {
            ancestors.pop();
        }
        let parent = &ancestors.last().expect("the outline root has level zero").1;
        let child = unsafe { PDFOutline::new() };
        unsafe {
            child.setLabel(Some(&NSString::from_str(&entry.title)));
            child.setDestination(Some(&target));
            parent.insertChild_atIndex(&child, parent.numberOfChildren());
        }
        ancestors.push((entry.level, child));
    }

    let written = unsafe {
        if root.numberOfChildren() > 0 {
            document.setOutlineRoot(Some(&root));
        }
        document.writeToURL(&file_url(destination))
    };
    if written {
        Ok(())
    } else {
        Err("macOS could not save the PDF with its bookmarks".to_string())
    }
}

fn file_url(path: &Path) -> Retained<NSURL> {
    NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()))
}

fn start_print(view: PlatformWebview, path: &Path, options: PdfExportOptions, result: PrintResult) {
    let (width, height) = page_size_inches(&options);
    let (top, bottom, left, right) = margins_inches(&options, false);
    if width <= left + right || height <= top + bottom {
        let _ = result.send(Err("PDF page margins leave no room for content".into()));
        return;
    }

    let Some(main_thread) = MainThreadMarker::new() else {
        let _ = result.send(Err("PDF rendering must run on the main thread".into()));
        return;
    };
    if NSPrintOperation::currentOperation(main_thread).is_some() {
        let _ = result.send(Err("Another macOS print operation is active".into()));
        return;
    }
    // Tauri keeps both handles valid for the duration of its main-thread callback.
    let (Some(webview), Some(parent)) = (unsafe {
        (
            view.inner().cast::<WKWebView>().as_ref(),
            view.ns_window().cast::<NSWindow>().as_ref(),
        )
    }) else {
        let _ = result.send(Err("The editor window closed before PDF export".into()));
        return;
    };

    let points_per_inch = 72.0;
    let info =
        unsafe { NSPrintInfo::initWithDictionary(NSPrintInfo::alloc(), &NSDictionary::new()) };
    info.setPaperSize(NSSize::new(
        width * points_per_inch,
        height * points_per_inch,
    ));
    info.setTopMargin(top * points_per_inch);
    info.setBottomMargin(bottom * points_per_inch);
    info.setLeftMargin(left * points_per_inch);
    info.setRightMargin(right * points_per_inch);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    info.setHorizontalPagination(NSPrintingPaginationMode::Automatic);
    info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
    let url = file_url(path);
    unsafe {
        info.setJobDisposition(NSPrintSaveJob);
        info.dictionary()
            .setObject_forKey(&url, ProtocolObject::from_ref(NSPrintJobSavingURL));
    }

    let operation = unsafe { webview.printOperationWithPrintInfo(&info) };
    operation.setShowsPrintPanel(false);
    operation.setShowsProgressPanel(false);
    let allocated = MyMarkPdfPrintDelegate::alloc(main_thread).set_ivars(PrintCompletion {
        result: Cell::new(Some(result)),
        operation,
    });
    let delegate: Retained<MyMarkPdfPrintDelegate> = unsafe { msg_send![super(allocated), init] };
    let context = Retained::into_raw(delegate.clone()).cast::<c_void>();
    unsafe {
        delegate
            .ivars()
            .operation
            .runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                parent,
                Some(&delegate),
                Some(sel!(printOperationDidRun:success:contextInfo:)),
                context,
            );
    }
}
