use serde::Deserialize;
use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
mod macos;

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
    pub header: Option<serde_json::Value>,
    pub footer: Option<serde_json::Value>,
    pub header_footer_styled: Option<bool>,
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

/// Computes WebView2 print margins in inches.
/// MarkText's `pdf.ts` injects `@page { margin: ...mm }` in CSS when exporting
/// from the renderer, so omitted `page_margin_*` fields default to 0.0 to avoid
/// doubling margins while explicit `page_margin_*` values (in mm) are honored.
pub fn margins_inches(opts: &PdfExportOptions, has_native_hf: bool) -> (f64, f64, f64, f64) {
    let min_hf = if has_native_hf { mm_to_inches(10.0) } else { 0.0 };
    let top = opts.page_margin_top.map(mm_to_inches).unwrap_or(0.0).max(min_hf);
    let bottom = opts.page_margin_bottom.map(mm_to_inches).unwrap_or(0.0).max(min_hf);
    let left = opts.page_margin_left.map(mm_to_inches).unwrap_or(0.0);
    let right = opts.page_margin_right.map(mm_to_inches).unwrap_or(0.0);
    (top, bottom, left, right)
}

pub fn format_header_footer_text(part: Option<&serde_json::Value>) -> String {
    let Some(obj) = part.and_then(|v| v.as_object()) else {
        return String::new();
    };
    if obj.get("type").and_then(|t| t.as_u64()) == Some(0) {
        return String::new();
    }
    let pieces: Vec<&str> = ["left", "center", "right"]
        .into_iter()
        .filter_map(|k| obj.get(k).and_then(|v| v.as_str()).map(str::trim))
        .filter(|s| !s.is_empty())
        .collect();
    pieces.join(" | ")
}

pub async fn export_window_to_pdf(
    window: &WebviewWindow,
    output_path: &str,
    opts: PdfExportOptions,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::sync::{Arc, Mutex};
        use crate::lock_unpoisoned;

        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        let out_path = output_path.to_string();
        let (width_in, height_in) = page_size_inches(&opts);
        let is_landscape = opts.is_landscape;

        let has_hf = opts
            .header
            .as_ref()
            .and_then(|h| h.get("type").and_then(|t| t.as_u64()))
            .unwrap_or(0)
            != 0
            || opts
                .footer
                .as_ref()
                .and_then(|f| f.get("type").and_then(|t| t.as_u64()))
                .unwrap_or(0)
                != 0;
        let (top_in, bottom_in, left_in, right_in) = margins_inches(&opts, has_hf);
        let header_title = format_header_footer_text(opts.header.as_ref());
        let footer_text = format_header_footer_text(opts.footer.as_ref());

        window
            .with_webview(move |webview| {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2Environment6, ICoreWebView2PrintSettings, ICoreWebView2_7,
                    COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE,
                    COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
                };
                use webview2_com::PrintToPdfCompletedHandler;
                use windows::core::{Interface, HSTRING};

                let sender = Arc::new(Mutex::new(Some(tx)));
                let cb_sender = sender.clone();
                let result: Result<(), String> = (|| {
                    let controller = webview.controller();
                    let core = unsafe { controller.CoreWebView2() }.map_err(|e| e.to_string())?;
                    let core7: ICoreWebView2_7 = core.cast().map_err(|e| e.to_string())?;
                    let env: ICoreWebView2Environment6 = webview
                        .environment()
                        .cast()
                        .map_err(|e| e.to_string())?;
                    let settings: ICoreWebView2PrintSettings =
                        unsafe { env.CreatePrintSettings() }.map_err(|e| e.to_string())?;

                    unsafe {
                        settings
                            .SetShouldPrintBackgrounds(true)
                            .map_err(|e| e.to_string())?;
                        settings
                            .SetShouldPrintHeaderAndFooter(has_hf)
                            .map_err(|e| e.to_string())?;
                        if !header_title.is_empty() {
                            let h = HSTRING::from(header_title.as_str());
                            let _ = settings.SetHeaderTitle(&h);
                        }
                        if !footer_text.is_empty() {
                            let f = HSTRING::from(footer_text.as_str());
                            let _ = settings.SetFooterUri(&f);
                        }
                        settings
                            .SetOrientation(if is_landscape {
                                COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
                            } else {
                                COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
                            })
                            .map_err(|e| e.to_string())?;
                        settings.SetPageWidth(width_in).map_err(|e| e.to_string())?;
                        settings.SetPageHeight(height_in).map_err(|e| e.to_string())?;
                        settings.SetMarginTop(top_in).map_err(|e| e.to_string())?;
                        settings
                            .SetMarginBottom(bottom_in)
                            .map_err(|e| e.to_string())?;
                        settings.SetMarginLeft(left_in).map_err(|e| e.to_string())?;
                        settings
                            .SetMarginRight(right_in)
                            .map_err(|e| e.to_string())?;
                    }

                    let path_h = HSTRING::from(out_path.as_str());
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                        if let Some(ch) = lock_unpoisoned(&cb_sender).take() {
                            if hr.is_ok() && ok {
                                let _ = ch.send(Ok(()));
                            } else {
                                let _ = ch.send(Err(format!("PrintToPdf failed: {:?}", hr)));
                            }
                        }
                        Ok(())
                    }));
                    unsafe { core7.PrintToPdf(&path_h, &settings, &handler) }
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

        rx.await.map_err(|_| "PrintToPdf channel dropped".to_string())?
    }
    #[cfg(target_os = "macos")]
    {
        macos::export_pdf(window, output_path, opts).await
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (window, output_path, opts);
        Err("PDF export requires WebView2 on Windows or native print fallback".into())
    }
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

pub fn effective_capture_scale(width: f64, height: f64, desired_scale: f64, dpr: f64) -> f64 {
    let safe_dpr = if dpr.is_finite() && dpr > 0.0 {
        dpr
    } else {
        1.0
    };
    let max_side = width.max(height).max(1.0);
    let target_scale = desired_scale / safe_dpr;
    let capped_scale = MAX_CAPTURE_DIMENSION_PX / (max_side * safe_dpr);
    target_scale.min(capped_scale).clamp(0.1, 3.0)
}

#[cfg(windows)]
async fn call_cdp_method(
    window: &WebviewWindow,
    method: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use std::sync::{Arc, Mutex};
    use crate::lock_unpoisoned;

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
                let core = unsafe { webview.controller().CoreWebView2() }
                    .map_err(|e| e.to_string())?;
                let method_h = HSTRING::from(method_owned.as_str());
                let params_h = HSTRING::from(params_json.as_str());
                let handler =
                    CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                        if let Some(ch) = lock_unpoisoned(&cb_sender).take() {
                            if hr.is_ok() {
                                let raw = if json.trim().is_empty() { "{}" } else { json.as_str() };
                                let parsed = serde_json::from_str::<serde_json::Value>(raw)
                                    .map_err(|e| e.to_string());
                                let _ = ch.send(parsed);
                            } else {
                                let _ = ch.send(Err(format!("CDP call failed: {:?}", hr)));
                            }
                        }
                        Ok(())
                    }));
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

    rx.await.map_err(|_| "CDP channel dropped".to_string())?
}

pub async fn export_window_to_image(
    window: &WebviewWindow,
    output_path: &str,
    kind: &str,
    opts: ImageExportOptions,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use base64::engine::general_purpose::STANDARD;
        use base64::Engine;
        use serde_json::json;

        let params = normalize_image_export_params(&opts, kind);
        let prepare_expr = format!(
            r#"(async () => {{
                const container = document.querySelector('article.print-container');
                if (!container) return {{ error: 'No print container found.' }};
                const root = document.documentElement;
                root.style.setProperty('--image-export-width', '{width}px');
                root.style.setProperty('--image-export-padding', '{padding}px');
                root.classList.add('image-export-active');
                document.body.classList.add('image-export-active');
                window.scrollTo(0, 0);
                await document.fonts.ready;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                return {{
                    width: Math.ceil(container.offsetWidth || {width}),
                    height: Math.ceil(container.scrollHeight || container.offsetHeight || 1),
                    dpr: Number(window.devicePixelRatio) || 1
                }};
            }})()"#,
            width = params.width,
            padding = params.padding,
        );

        let cleanup_expr = r#"(() => {
            const root = document.documentElement;
            root.classList.remove('image-export-active');
            document.body.classList.remove('image-export-active');
            root.style.removeProperty('--image-export-width');
            root.style.removeProperty('--image-export-padding');
            return true;
        })()"#;

        let result: Result<(), String> = (async {
            let prep = call_cdp_method(
                window,
                "Runtime.evaluate",
                json!({
                    "expression": prepare_expr,
                    "awaitPromise": true,
                    "returnByValue": true
                }),
            )
            .await?;

            let value = prep
                .pointer("/result/value")
                .ok_or_else(|| "Failed to prepare document for image export.".to_string())?;
            if let Some(err) = value.get("error").and_then(|e| e.as_str()) {
                return Err(err.to_string());
            }
            let width = value
                .get("width")
                .and_then(|v| v.as_f64())
                .unwrap_or(params.width)
                .max(1.0);
            let height = value
                .get("height")
                .and_then(|v| v.as_f64())
                .unwrap_or(1.0)
                .max(1.0);
            let dpr = value.get("dpr").and_then(|v| v.as_f64()).unwrap_or(1.0);
            let scale = effective_capture_scale(width, height, params.scale, dpr);

            let mut capture_params = json!({
                "format": params.format,
                "fromSurface": true,
                "captureBeyondViewport": true,
                "clip": {
                    "x": 0,
                    "y": 0,
                    "width": width,
                    "height": height,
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
                .ok_or_else(|| "WebView2 returned empty screenshot data.".to_string())?;
            let bytes = STANDARD
                .decode(encoded)
                .map_err(|e| format!("Failed to decode captured image: {}", e))?;
            let out = output_path.to_string();
            tokio::task::spawn_blocking(move || crate::filesystem::atomic_write_bytes(&out, &bytes))
                .await
                .map_err(|e| e.to_string())??;
            Ok(())
        })
        .await;

        let _ = call_cdp_method(
            window,
            "Runtime.evaluate",
            json!({ "expression": cleanup_expr }),
        )
        .await;
        result
    }
    #[cfg(not(windows))]
    {
        let _ = (window, output_path, kind, opts);
        Err("Image export requires WebView2 on Windows".into())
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
                        let _ = unsafe {
                            core16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM)
                        };
                        return;
                    }
                }
                if let Ok(c) = unsafe { webview.controller().CoreWebView2() } {
                    let _ = unsafe {
                        c.ExecuteScript(windows::core::w!("window.print()"), None)
                    };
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
    use serde_json::json;

    #[test]
    fn margins_inches_avoids_doubling_and_converts_mm_accurately() {
        let default_opts = PdfExportOptions::default();
        assert_eq!(margins_inches(&default_opts, false), (0.0, 0.0, 0.0, 0.0));

        let hf_opts = PdfExportOptions::default();
        let (t, b, l, r) = margins_inches(&hf_opts, true);
        assert!((t - 10.0 / 25.4).abs() < 1e-6);
        assert!((b - 10.0 / 25.4).abs() < 1e-6);
        assert_eq!(l, 0.0);
        assert_eq!(r, 0.0);

        let explicit = PdfExportOptions {
            page_margin_top: Some(25.4),
            page_margin_bottom: Some(12.7),
            page_margin_left: Some(25.4),
            page_margin_right: Some(-5.0),
            ..Default::default()
        };
        let (t2, b2, l2, r2) = margins_inches(&explicit, false);
        assert!((t2 - 1.0).abs() < 1e-6);
        assert!((b2 - 0.5).abs() < 1e-6);
        assert!((l2 - 1.0).abs() < 1e-6);
        assert_eq!(r2, 0.0);
    }

    #[test]
    fn header_footer_text_combines_left_center_right() {
        let disabled = json!({ "type": 0, "left": "A", "center": "B" });
        assert_eq!(format_header_footer_text(Some(&disabled)), "");

        let combined = json!({ "type": 2, "left": "Title", "center": "", "right": "Page 1" });
        assert_eq!(format_header_footer_text(Some(&combined)), "Title | Page 1");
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

        assert_eq!(effective_capture_scale(1000.0, 2000.0, 2.0, 1.0), 2.0);
        assert!((effective_capture_scale(1000.0, 2000.0, 2.0, 1.5) - 4.0 / 3.0).abs() < 1e-6);
        assert!((effective_capture_scale(1000.0, 16000.0, 2.0, 1.0) - 1.0).abs() < 1e-6);
        assert!((effective_capture_scale(1000.0, 16000.0, 2.0, 1.5) - 2.0 / 3.0).abs() < 1e-6);
        assert!((effective_capture_scale(1000.0, 32000.0, 2.0, 1.0) - 0.5).abs() < 1e-6);
    }
}
