use std::cell::Cell;
use std::time::Duration;

use block2::RcBlock;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{sel, MainThreadMarker};
use objc2_core_foundation::{CFData, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGColorSpace, CGContext, CGDataProvider, CGImageAlphaInfo,
    CGImageByteOrderInfo, CGPDFBox, CGPDFDocument, CGPDFPage,
};
use objc2_foundation::{NSData, NSError, NSString};
use objc2_web_kit::{WKContentWorld, WKPDFConfiguration, WKWebView};
use tauri::WebviewWindow;
use tokio::sync::oneshot;

use super::{encode_image, prepare_image_script, CaptureLayout, NormalizedImageExportParams};

pub(super) async fn ensure_image_export_supported(window: &WebviewWindow) -> Result<(), String> {
    request_on_main_thread(window, |view, _, result| {
        let supported =
            view.respondsToSelector(sel!(createPDFWithConfiguration:completionHandler:));
        let _ = result.send(if supported {
            Ok(())
        } else {
            Err(crate::i18n::t("exportSettings.image.requiresNewerMac"))
        });
    })
    .await
}

pub(super) async fn capture_image(
    window: &WebviewWindow,
    params: NormalizedImageExportParams,
) -> Result<Vec<u8>, String> {
    let (layout, zoom) = measure(window, &params).await?;
    let scale = layout.output_scale(params.scale)?;
    let (width, height) = layout.output_dimensions(scale);
    let page_width = (f64::from(layout.width) * zoom).ceil();
    let page_height = (f64::from(layout.height) * zoom).ceil() as u32;
    let mut image = image::RgbImage::new(width, height);
    let mut row = 0;

    // WebKit can draw offscreen content into a PDF rectangle in page coordinates.
    // Strips keep each PDF page and its rasterization independent of the document length.
    const STRIP_HEIGHT: u32 = 2048;
    for start in (0..page_height).step_by(STRIP_HEIGHT as usize) {
        let end = start.saturating_add(STRIP_HEIGHT).min(page_height);
        let next_row = (u64::from(end) * u64::from(height) / u64::from(page_height)) as u32;
        if next_row == row {
            continue;
        }
        let data = capture_strip(window, page_width, start, end - start).await?;
        let rows = next_row - row;
        let strip = tokio::task::spawn_blocking(move || rasterize(&data, width, rows))
            .await
            .map_err(|error| error.to_string())??;
        image::imageops::replace(&mut image, &strip, 0, i64::from(row));
        row = next_row;
    }

    tokio::task::spawn_blocking(move || encode_image(image, &params))
        .await
        .map_err(|error| error.to_string())?
}

async fn request_on_main_thread<T>(
    window: &WebviewWindow,
    operation: impl FnOnce(&WKWebView, MainThreadMarker, oneshot::Sender<Result<T, String>>)
        + Send
        + 'static,
) -> Result<T, String>
where
    T: Send + 'static,
{
    let (result, finished) = oneshot::channel();
    window
        .with_webview(move |platform| {
            // Tauri guarantees the webview handle during this main-thread callback.
            let Some(view) = (unsafe { platform.inner().cast::<WKWebView>().as_ref() }) else {
                let _ = result.send(Err("The editor window closed before image export".into()));
                return;
            };
            let Some(main_thread) = MainThreadMarker::new() else {
                let _ = result.send(Err("Image capture must start on the main thread".into()));
                return;
            };
            operation(view, main_thread, result);
        })
        .map_err(|error| error.to_string())?;
    tokio::time::timeout(Duration::from_secs(90), finished)
        .await
        .map_err(|_| "WebKit did not finish image capture".to_string())?
        .map_err(|_| "WebKit stopped image capture".to_string())?
}

async fn measure(
    window: &WebviewWindow,
    params: &NormalizedImageExportParams,
) -> Result<(CaptureLayout, f64), String> {
    let script = format!(
        "return JSON.stringify(await {});",
        prepare_image_script(params)
    );
    request_on_main_thread(window, move |view, main_thread, result| {
        let zoom = unsafe { view.pageZoom() };
        let result = Cell::new(Some(result));
        let done = RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
            if let Some(result) = result.take() {
                let value =
                    unsafe { value.as_ref() }.and_then(|value| value.downcast_ref::<NSString>());
                let outcome = value.ok_or_else(|| webkit_error(error)).and_then(|value| {
                    serde_json::from_str(&value.to_string()).map_err(|err| err.to_string())
                });
                let _ = result.send(outcome.map(|layout| (layout, zoom)));
            }
        });
        unsafe {
            view.callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler(
                &NSString::from_str(&script),
                None,
                None,
                &WKContentWorld::pageWorld(main_thread),
                Some(&done),
            );
        }
    })
    .await
}

async fn capture_strip(
    window: &WebviewWindow,
    width: f64,
    top: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    request_on_main_thread(window, move |view, main_thread, result| {
        let config = unsafe { WKPDFConfiguration::new(main_thread) };
        let rect = CGRect::new(
            CGPoint::new(0.0, f64::from(top)),
            CGSize::new(width, f64::from(height)),
        );
        let result = Cell::new(Some(result));
        let done = RcBlock::new(move |pdf: *mut NSData, error: *mut NSError| {
            if let Some(result) = result.take() {
                let bytes = unsafe { pdf.as_ref() }
                    .map(NSData::to_vec)
                    .ok_or_else(|| webkit_error(error));
                let _ = result.send(bytes);
            }
        });
        unsafe {
            config.setRect(rect);
            view.createPDFWithConfiguration_completionHandler(Some(&config), &done);
        }
    })
    .await
}

fn webkit_error(error: *mut NSError) -> String {
    unsafe { error.as_ref() }
        .map(|error| error.localizedDescription().to_string())
        .unwrap_or_else(|| "WebKit did not return a document snapshot".into())
}

fn rasterize(data: &[u8], width: u32, height: u32) -> Result<image::RgbImage, String> {
    let data = CFData::from_bytes(data);
    let provider =
        CGDataProvider::with_cf_data(Some(&data)).ok_or("Could not read snapshot data")?;
    let document =
        CGPDFDocument::with_provider(Some(&provider)).ok_or("Invalid WebKit PDF snapshot")?;
    let page = CGPDFDocument::page(Some(&document), 1).ok_or("Missing WebKit PDF snapshot page")?;
    let bounds = CGPDFPage::box_rect(Some(&page), CGPDFBox::MediaBox);
    if bounds.size.width <= 0.0 || bounds.size.height <= 0.0 {
        return Err("Invalid WebKit PDF snapshot dimensions".into());
    }

    let stride = width as usize * 4;
    let mut pixels = vec![0_u8; stride * height as usize];
    let colors =
        CGColorSpace::new_device_rgb().ok_or("Could not create the snapshot color space")?;
    // The context borrows the pixel buffer until it is released below.
    let context = unsafe {
        CGBitmapContextCreate(
            pixels.as_mut_ptr().cast(),
            width as usize,
            height as usize,
            8,
            stride,
            Some(&colors),
            CGImageByteOrderInfo::Order32Big.0 | CGImageAlphaInfo::NoneSkipLast.0,
        )
    }
    .ok_or("Could not create the snapshot bitmap context")?;
    CGContext::set_rgb_fill_color(Some(&context), 1.0, 1.0, 1.0, 1.0);
    CGContext::fill_rect(
        Some(&context),
        CGRect::new(
            CGPoint::ZERO,
            CGSize::new(f64::from(width), f64::from(height)),
        ),
    );
    CGContext::scale_ctm(
        Some(&context),
        f64::from(width) / bounds.size.width,
        f64::from(height) / bounds.size.height,
    );
    CGContext::translate_ctm(Some(&context), -bounds.origin.x, -bounds.origin.y);
    CGContext::draw_pdf_page(Some(&context), Some(&page));
    drop(context);

    let rgb = pixels
        .chunks_exact(4)
        .flat_map(|pixel| [pixel[0], pixel[1], pixel[2]])
        .collect();
    image::RgbImage::from_raw(width, height, rgb)
        .ok_or_else(|| "Could not read the snapshot pixels".into())
}
