use std::cell::RefCell;
use std::io::Read;
use std::path::PathBuf;
use std::rc::Rc;

use gtk::{cairo, glib, PageSetup, PaperSize, PrintSettings, Unit};
use javascriptcore::ValueExt;
use tauri::WebviewWindow;
use tokio::sync::oneshot;
use webkit2gtk::{
    PrintOperation, PrintOperationExt, SettingsExt, SnapshotOptions, SnapshotRegion, WebView,
    WebViewExt,
};

use super::{
    encode_image, margins_inches, page_size_inches, prepare_image_script, CaptureLayout,
    NormalizedImageExportParams, PdfExportOptions, MAX_CAPTURE_DIMENSION_PX, MAX_CAPTURE_PIXELS,
};

pub(super) async fn export_pdf(
    window: &WebviewWindow,
    output_path: &str,
    options: PdfExportOptions,
) -> Result<(), String> {
    let (width, height) = page_size_inches(&options);
    let (top, bottom, left, right) = margins_inches(&options);
    if width <= left + right || height <= top + bottom {
        return Err("PDF page margins leave no room for content".into());
    }

    let destination = PathBuf::from(output_path);
    let parent = destination
        .parent()
        .ok_or("Missing PDF destination folder")?;
    let staging = tempfile::Builder::new()
        .prefix(".mymark-pdf-")
        .tempdir_in(parent)
        .map_err(|error| error.to_string())?;
    let staged_pdf = staging.path().join("export.pdf");
    let uri = url::Url::from_file_path(&staged_pdf).map_err(|_| "Invalid PDF destination")?;
    let (result, finished) = oneshot::channel();
    window
        .with_webview(move |view| {
            let paper = PaperSize::new_custom("mymark", "MyMark", width, height, Unit::Inch);
            let setup = PageSetup::new();
            setup.set_paper_size(&paper);
            setup.set_top_margin(top, Unit::Inch);
            setup.set_bottom_margin(bottom, Unit::Inch);
            setup.set_left_margin(left, Unit::Inch);
            setup.set_right_margin(right, Unit::Inch);

            let settings = PrintSettings::new();
            settings.set_paper_size(&paper);
            // GTK looks up the virtual printer by its localized display name.
            settings.set_printer(&glib::dgettext(Some("gtk30"), "Print to File"));
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_FILE_FORMAT, Some("pdf"));
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_URI, Some(uri.as_str()));

            let view = view.inner();
            let background_setting = view.settings().map(|settings| {
                let previous = settings.is_print_backgrounds();
                settings.set_print_backgrounds(true);
                (settings, previous)
            });
            let operation = PrintOperation::new(&view);
            operation.set_page_setup(&setup);
            operation.set_print_settings(&settings);
            let error = Rc::new(RefCell::new(None));
            let failure = error.clone();
            operation.connect_failed(move |_, err| {
                failure.replace(Some(err.to_string()));
            });
            let result = RefCell::new(Some(result));
            operation.connect_finished(move |_| {
                if let Some((settings, previous)) = &background_setting {
                    settings.set_print_backgrounds(*previous);
                }
                if let Some(result) = result.take() {
                    let _ = result.send(error.take().map_or(Ok(()), Err));
                }
            });
            operation.print();
        })
        .map_err(|error| error.to_string())?;
    finished
        .await
        .map_err(|_| "WebKitGTK did not finish the PDF export".to_string())??;

    tokio::task::spawn_blocking(move || {
        let _staging = staging;
        let mut header = [0; 5];
        let mut pdf = std::fs::File::open(&staged_pdf).map_err(|error| error.to_string())?;
        pdf.read_exact(&mut header)
            .map_err(|error| error.to_string())?;
        if &header != b"%PDF-" {
            return Err("WebKitGTK did not produce a PDF".into());
        }
        std::fs::rename(staged_pdf, destination).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

pub(super) async fn capture_image(
    window: &WebviewWindow,
    params: NormalizedImageExportParams,
) -> Result<Vec<u8>, String> {
    let (result, finished) = oneshot::channel();
    let script = format!(
        "return JSON.stringify(await {});",
        prepare_image_script(&params)
    );
    let scale = params.scale;
    window
        .with_webview(move |view| {
            glib::MainContext::default().spawn_local(async move {
                let result_pixels = capture_pixels(&view.inner(), &script, scale).await;
                let _ = result.send(result_pixels);
            });
        })
        .map_err(|error| error.to_string())?;

    let (width, height, data) = finished
        .await
        .map_err(|_| "WebKitGTK did not finish the snapshot".to_string())??;
    tokio::task::spawn_blocking(move || {
        let rgb = data
            .chunks_exact(4)
            .flat_map(|pixel| {
                let [_, red, green, blue] =
                    u32::from_ne_bytes([pixel[0], pixel[1], pixel[2], pixel[3]]).to_be_bytes();
                [red, green, blue]
            })
            .collect();
        let pixels = image::RgbImage::from_raw(width, height, rgb)
            .ok_or("WebKitGTK returned invalid snapshot pixels")?;
        encode_image(pixels, &params)
    })
    .await
    .map_err(|error| error.to_string())?
}

async fn measure(view: &WebView, script: &str) -> Result<CaptureLayout, String> {
    let value = view
        .call_async_javascript_function_future(script, None, None, None)
        .await
        .map_err(|error| error.to_string())?;
    serde_json::from_str(&value.to_str()).map_err(|error| error.to_string())
}

async fn capture_pixels(
    view: &WebView,
    script: &str,
    desired_scale: f64,
) -> Result<(u32, u32, Vec<u8>), String> {
    let layout = measure(view, script).await?;
    let scale = layout.output_scale(desired_scale)?;
    let previous_zoom = view.zoom_level();
    // WebKitGTK applies page zoom separately from the CSS device pixel ratio.
    view.set_zoom_level(scale / layout.dpr);
    let result = async {
        let layout = measure(view, script).await?;
        let scale = layout.output_scale(desired_scale)?;
        let raster_scale = layout.dpr * view.zoom_level();
        let padded_width = f64::from(layout.document_width) * raster_scale;
        let padded_height = f64::from(layout.document_height) * raster_scale;
        if padded_width.max(padded_height) > MAX_CAPTURE_DIMENSION_PX + 1.0
            || padded_width * padded_height > MAX_CAPTURE_PIXELS * 1.01
        {
            return Err(crate::i18n::t("exportSettings.image.tooLarge"));
        }
        let surface = view
            .snapshot_future(SnapshotRegion::FullDocument, SnapshotOptions::empty())
            .await
            .map_err(|error| error.to_string())?;
        let (width, height) = layout.output_dimensions(scale);
        let source_width = f64::from(layout.width) * raster_scale;
        let source_height = f64::from(layout.height) * raster_scale;
        let pixels = resize_snapshot(&surface, (source_width, source_height), (width, height))?;
        Ok((width, height, pixels))
    }
    .await;
    view.set_zoom_level(previous_zoom);
    result
}

fn resize_snapshot(
    surface: &cairo::Surface,
    (source_width, source_height): (f64, f64),
    (width, height): (u32, u32),
) -> Result<Vec<u8>, String> {
    let source = cairo::ImageSurface::try_from(surface.clone())
        .map_err(|_| "WebKitGTK did not return an image surface")?;
    if source_width > f64::from(source.width()) + 1.0
        || source_height > f64::from(source.height()) + 1.0
    {
        return Err("WebKitGTK did not capture the full document".into());
    }

    // The WebKit surface can include the viewport beyond the article. Crop as it is scaled.
    let destination =
        cairo::ImageSurface::create(cairo::Format::Rgb24, width as i32, height as i32)
            .map_err(|error| error.to_string())?;
    let context = cairo::Context::new(&destination).map_err(|error| error.to_string())?;
    context.set_source_rgb(1.0, 1.0, 1.0);
    context.paint().map_err(|error| error.to_string())?;
    source.set_device_scale(1.0, 1.0);
    context.scale(
        f64::from(width) / source_width,
        f64::from(height) / source_height,
    );
    context
        .set_source_surface(&source, 0.0, 0.0)
        .map_err(|error| error.to_string())?;
    context.paint().map_err(|error| error.to_string())?;
    let mut pixels = Vec::new();
    destination
        .with_data(|data| pixels.extend_from_slice(data))
        .map_err(|error| error.to_string())?;
    Ok(pixels)
}
