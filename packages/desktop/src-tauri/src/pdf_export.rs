use serde::Deserialize;
use tauri::WebviewWindow;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod macos_image;

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportOptions {
    pub page_size: Option<String>,
    pub page_size_width: Option<f64>,
    pub page_size_height: Option<f64>,
    #[serde(default)]
    pub is_landscape: bool,
    pub page_margin_top: Option<f64>,
    pub page_margin_bottom: Option<f64>,
    pub page_margin_left: Option<f64>,
    pub page_margin_right: Option<f64>,
    #[cfg(target_os = "macos")]
    bookmark_outline: Option<macos::BookmarkOutline>,
}

pub fn mm_to_inches(mm: f64) -> f64 {
    mm.max(0.0) / 25.4
}

pub fn page_size_inches(opts: &PdfExportOptions) -> (f64, f64) {
    let base = match opts.page_size.as_deref().unwrap_or("A4") {
        "A3" => (11.69, 16.54),
        "A5" => (5.83, 8.27),
        "Legal" => (8.5, 14.0),
        "Letter" => (8.5, 11.0),
        "Tabloid" => (11.0, 17.0),
        "custom" => {
            let w_mm = opts.page_size_width.unwrap_or(210.0);
            let h_mm = opts.page_size_height.unwrap_or(297.0);
            (mm_to_inches(w_mm).max(1.0), mm_to_inches(h_mm).max(1.0))
        }
        _ => (8.27, 11.69), // A4
    };
    if opts.is_landscape {
        (base.1, base.0)
    } else {
        base
    }
}

/// Omitted margins default to zero because the print stylesheet already declares them.
pub fn margins_inches(opts: &PdfExportOptions) -> (f64, f64, f64, f64) {
    let top = opts.page_margin_top.map(mm_to_inches).unwrap_or(0.0);
    let bottom = opts.page_margin_bottom.map(mm_to_inches).unwrap_or(0.0);
    let left = opts.page_margin_left.map(mm_to_inches).unwrap_or(0.0);
    let right = opts.page_margin_right.map(mm_to_inches).unwrap_or(0.0);
    (top, bottom, left, right)
}

pub async fn export_window_to_pdf(
    window: &WebviewWindow,
    output_path: &str,
    opts: PdfExportOptions,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use base64::engine::general_purpose::STANDARD;
        use base64::Engine;
        use serde_json::json;

        let (width_in, height_in) = page_size_inches(&opts);
        let (top_in, bottom_in, left_in, right_in) = margins_inches(&opts);
        if width_in <= left_in + right_in || height_in <= top_in + bottom_in {
            return Err("PDF page margins leave no room for content".into());
        }

        // Chromium can attach headings to their final print locations while it paginates.
        let pdf = call_cdp_method(
            window,
            "Page.printToPDF",
            json!({
                "paperWidth": width_in,
                "paperHeight": height_in,
                "marginTop": top_in,
                "marginBottom": bottom_in,
                "marginLeft": left_in,
                "marginRight": right_in,
                "printBackground": true,
                "generateTaggedPDF": true,
                "generateDocumentOutline": true
            }),
        )
        .await?;
        let encoded = pdf
            .get("data")
            .and_then(|data| data.as_str())
            .filter(|data| !data.is_empty())
            .ok_or("WebView2 returned empty PDF data")?;
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|error| error.to_string())?;
        write_export_bytes(output_path, bytes).await
    }
    #[cfg(target_os = "macos")]
    {
        macos::export_pdf(window, output_path, opts).await
    }
    #[cfg(target_os = "linux")]
    {
        linux::export_pdf(window, output_path, opts).await
    }
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    {
        let _ = (window, output_path, opts);
        Err("Direct PDF export is unavailable on this platform".into())
    }
}

async fn write_export_bytes(path: &str, bytes: Vec<u8>) -> Result<(), String> {
    let path = path.to_string();
    tokio::task::spawn_blocking(move || crate::filesystem::atomic_write_bytes(&path, &bytes))
        .await
        .map_err(|error| error.to_string())?
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImageExportOptions {
    pub image_width: Option<f64>,
    pub image_scale: Option<f64>,
    pub image_padding: Option<f64>,
    pub image_quality: Option<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NormalizedImageExportParams {
    pub format: &'static str,
    pub width: f64,
    pub padding: f64,
    pub scale: f64,
    pub quality: u8,
}

const MAX_CAPTURE_DIMENSION_PX: f64 = 16_000.0;
const MAX_CAPTURE_PIXELS: f64 = 32_000_000.0;

pub fn normalize_image_export_params(
    opts: &ImageExportOptions,
    kind: &str,
) -> NormalizedImageExportParams {
    let format = if kind == "jpeg" { "jpeg" } else { "png" };
    let width = opts.image_width.unwrap_or(1000.0).clamp(320.0, 3840.0);
    let padding = opts.image_padding.unwrap_or(40.0).clamp(0.0, 200.0);
    let scale = opts.image_scale.unwrap_or(2.0).clamp(1.0, 3.0);
    let quality = opts.image_quality.unwrap_or(92).clamp(1, 100);
    NormalizedImageExportParams {
        format,
        width,
        padding,
        scale,
        quality,
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CaptureLayout {
    // The article's extent in page CSS pixels, including padding.
    width: u32,
    height: u32,
    dpr: f64,
    #[cfg(target_os = "linux")]
    document_width: u32,
    #[cfg(target_os = "linux")]
    document_height: u32,
}

impl CaptureLayout {
    fn output_scale(self, desired_scale: f64) -> Result<f64, String> {
        let width = f64::from(self.width);
        let height = f64::from(self.height);
        if width == 0.0 || height == 0.0 || !self.dpr.is_finite() || self.dpr <= 0.0 {
            return Err("Could not measure the document for image export".into());
        }
        let scale = desired_scale
            .min(MAX_CAPTURE_DIMENSION_PX / width.max(height))
            .min((MAX_CAPTURE_PIXELS / (width * height)).sqrt());
        if (width.min(height) * scale).floor() < 1.0 {
            return Err(crate::i18n::t("exportSettings.image.tooLarge"));
        }
        Ok(scale)
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    fn output_dimensions(self, scale: f64) -> (u32, u32) {
        (
            (f64::from(self.width) * scale).floor() as u32,
            (f64::from(self.height) * scale).floor() as u32,
        )
    }
}

fn prepare_image_script(params: &NormalizedImageExportParams) -> String {
    format!(
        r#"(async () => {{
            const container = document.querySelector('article.print-container');
            if (!container) throw new Error('No print container found.');
            const root = document.documentElement;
            root.style.setProperty('--image-export-width', '{width}px');
            root.style.setProperty('--image-export-padding', '{padding}px');
            root.classList.add('image-export-active');
            document.body.classList.add('image-export-active');
            window.scrollTo(0, 0);
            await new Promise(resolve => requestAnimationFrame(resolve));
            await document.fonts.ready;
            await new Promise(resolve => requestAnimationFrame(resolve));
            const width = container.offsetWidth;
            const height = Math.max(container.offsetHeight, container.scrollHeight);
            return {{
                width, height,
                dpr: window.devicePixelRatio,
                documentWidth: Math.max(width, root.scrollWidth, window.innerWidth),
                documentHeight: Math.max(height, root.scrollHeight, window.innerHeight)
            }};
        }})()"#,
        width = params.width,
        padding = params.padding,
    )
}

#[cfg(windows)]
async fn call_cdp_method(
    window: &WebviewWindow,
    method: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use crate::lock_unpoisoned;
    use std::sync::{Arc, Mutex};

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<serde_json::Value, String>>();
    let method_owned = method.to_string();
    let params_json = params.to_string();

    window
        .with_webview(move |webview| {
            use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
            use windows::core::HSTRING;

            let sender = Arc::new(Mutex::new(Some(tx)));
            let cb_sender = sender.clone();
            let result: Result<(), String> = (|| {
                let core =
                    unsafe { webview.controller().CoreWebView2() }.map_err(|e| e.to_string())?;
                let method_h = HSTRING::from(method_owned.as_str());
                let params_h = HSTRING::from(params_json.as_str());
                let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                    move |hr, json| {
                        if let Some(ch) = lock_unpoisoned(&cb_sender).take() {
                            if hr.is_ok() {
                                let raw = if json.trim().is_empty() {
                                    "{}"
                                } else {
                                    json.as_str()
                                };
                                let parsed = serde_json::from_str::<serde_json::Value>(raw)
                                    .map_err(|e| e.to_string());
                                let _ = ch.send(parsed);
                            } else {
                                let _ = ch.send(Err(format!("CDP call failed: {:?}", hr)));
                            }
                        }
                        Ok(())
                    },
                ));
                unsafe { core.CallDevToolsProtocolMethod(&method_h, &params_h, &handler) }
                    .map_err(|e| e.to_string())?;
                Ok(())
            })();

            if let Err(err) = result {
                if let Some(ch) = lock_unpoisoned(&sender).take() {
                    let _ = ch.send(Err(err));
                }
            }
        })
        .map_err(|e| e.to_string())?;

    tokio::time::timeout(std::time::Duration::from_secs(90), rx)
        .await
        .map_err(|_| format!("WebView2 did not complete {method}"))?
        .map_err(|_| "CDP channel dropped".to_string())?
}

#[cfg(windows)]
async fn capture_windows_image(
    window: &WebviewWindow,
    params: NormalizedImageExportParams,
) -> Result<Vec<u8>, String> {
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use serde_json::json;

    let prepared = call_cdp_method(
        window,
        "Runtime.evaluate",
        json!({
            "expression": prepare_image_script(&params),
            "awaitPromise": true,
            "returnByValue": true
        }),
    )
    .await?;
    let value = prepared
        .pointer("/result/value")
        .ok_or("Could not prepare the document for image export")?;
    let layout = CaptureLayout::deserialize(value).map_err(|error| error.to_string())?;
    let scale = layout.output_scale(params.scale)? / layout.dpr;

    let mut capture_params = json!({
        "format": params.format,
        "fromSurface": true,
        "captureBeyondViewport": true,
        "clip": {
            "x": 0,
            "y": 0,
            "width": layout.width,
            "height": layout.height,
            "scale": scale
        }
    });
    if params.format == "jpeg" {
        capture_params["quality"] = json!(params.quality);
    }

    let shot = call_cdp_method(window, "Page.captureScreenshot", capture_params).await?;
    let encoded = shot
        .get("data")
        .and_then(|d| d.as_str())
        .filter(|s| !s.is_empty())
        .ok_or("WebView2 returned empty screenshot data")?;
    STANDARD.decode(encoded).map_err(|error| error.to_string())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn encode_image(
    pixels: image::RgbImage,
    params: &NormalizedImageExportParams,
) -> Result<Vec<u8>, String> {
    use image::{
        codecs::jpeg::JpegEncoder, codecs::png::PngEncoder, ExtendedColorType, ImageEncoder,
    };

    let mut bytes = Vec::new();
    let (width, height) = pixels.dimensions();
    if params.format == "jpeg" {
        JpegEncoder::new_with_quality(&mut bytes, params.quality).encode(
            pixels.as_raw(),
            width,
            height,
            ExtendedColorType::Rgb8,
        )
    } else {
        PngEncoder::new(&mut bytes).write_image(
            pixels.as_raw(),
            width,
            height,
            ExtendedColorType::Rgb8,
        )
    }
    .map_err(|error| error.to_string())?;
    Ok(bytes)
}

pub async fn ensure_image_export_supported(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return macos_image::ensure_image_export_supported(window).await;

    #[cfg(not(target_os = "macos"))]
    let _ = window;
    #[cfg(any(windows, target_os = "linux"))]
    return Ok(());
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    Err("Image export is unavailable on this platform".into())
}

pub async fn export_window_to_image(
    window: &WebviewWindow,
    output_path: &str,
    kind: &str,
    opts: ImageExportOptions,
) -> Result<(), String> {
    let params = normalize_image_export_params(&opts, kind);
    #[cfg(windows)]
    let bytes = capture_windows_image(window, params).await?;
    #[cfg(target_os = "macos")]
    let bytes = macos_image::capture_image(window, params).await?;
    #[cfg(target_os = "linux")]
    let bytes = linux::capture_image(window, params).await?;
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    return write_export_bytes(output_path, bytes).await;
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    {
        let _ = (window, output_path, params);
        Err("Image export is unavailable on this platform".into())
    }
}

pub fn show_print_ui(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    {
        window
            .with_webview(|webview| {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_16, COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM,
                };
                use windows::core::Interface;
                if let Ok(core) = unsafe { webview.controller().CoreWebView2() } {
                    if let Ok(core16) = core.cast::<ICoreWebView2_16>() {
                        let _ =
                            unsafe { core16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM) };
                        return;
                    }
                }
                if let Ok(c) = unsafe { webview.controller().CoreWebView2() } {
                    let _ = unsafe { c.ExecuteScript(windows::core::w!("window.print()"), None) };
                }
            })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        window.eval("window.print()").map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn margins_inches_avoids_doubling_and_converts_mm_accurately() {
        let default_opts = PdfExportOptions::default();
        assert_eq!(margins_inches(&default_opts), (0.0, 0.0, 0.0, 0.0));

        let explicit = PdfExportOptions {
            page_margin_top: Some(25.4),
            page_margin_bottom: Some(12.7),
            page_margin_left: Some(25.4),
            page_margin_right: Some(-5.0),
            ..Default::default()
        };
        let (t2, b2, l2, r2) = margins_inches(&explicit);
        assert!((t2 - 1.0).abs() < 1e-6);
        assert!((b2 - 0.5).abs() < 1e-6);
        assert!((l2 - 1.0).abs() < 1e-6);
        assert_eq!(r2, 0.0);
    }

    #[test]
    fn image_export_params_and_scale_clamp_safely() {
        let defaults = normalize_image_export_params(&ImageExportOptions::default(), "png");
        assert_eq!(defaults.format, "png");
        assert_eq!(defaults.width, 1000.0);
        assert_eq!(defaults.padding, 40.0);
        assert_eq!(defaults.scale, 2.0);
        assert_eq!(defaults.quality, 92);

        let custom = normalize_image_export_params(
            &ImageExportOptions {
                image_width: Some(5000.0),
                image_scale: Some(5.0),
                image_padding: Some(-10.0),
                image_quality: Some(0),
            },
            "jpeg",
        );
        assert_eq!(custom.format, "jpeg");
        assert_eq!(custom.width, 3840.0);
        assert_eq!(custom.padding, 0.0);
        assert_eq!(custom.scale, 3.0);
        assert_eq!(custom.quality, 1);

        let layout = CaptureLayout {
            width: 1000,
            height: 32_000,
            dpr: 1.5,
            #[cfg(target_os = "linux")]
            document_width: 1000,
            #[cfg(target_os = "linux")]
            document_height: 32_000,
        };
        assert_eq!(layout.output_scale(2.0).unwrap(), 0.5);

        let wide = CaptureLayout {
            width: 4000,
            height: 8000,
            ..layout
        };
        assert_eq!(wide.output_scale(3.0).unwrap(), 1.0);
    }
}
