use crate::filesystem::is_image_file;
use crate::shell_ops::find_executable;
use regex::Regex;
use serde::Deserialize;
use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::{LazyLock, OnceLock};
use std::time::{Duration, Instant};
use tempfile::TempDir;

static PICGO_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .expect("failed to construct PicGo client")
});

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadPreferences {
    pub current_uploader: String,
    #[serde(default)]
    pub cli_script: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadRequest {
    #[serde(default)]
    pub pathname: String,
    pub image: Value,
    pub is_path: bool,
    pub preferences: UploadPreferences,
}

fn ansi_sgr_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;]*m").unwrap())
}

fn kv_url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(?:success|succeeded|uploaded)\s*:?\s*(https?://\S+)").unwrap()
    })
}

fn parse_picgo_output(text: &str) -> Option<String> {
    let cleaned = ansi_sgr_re().replace_all(text, "");
    if let Some(url) = parse_picgo_json(&cleaned) {
        return Some(url);
    }
    for raw_line in cleaned.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('{') {
            if let Some(url) = parse_picgo_json(line) {
                return Some(url);
            }
        }
        if let Some(caps) = kv_url_re().captures(line) {
            if let Some(url) = caps.get(1) {
                return Some(url.as_str().to_string());
            }
        }
    }
    if let Some((_, tail)) = cleaned.rsplit_once("[PicGo SUCCESS]:") {
        let cand = tail.trim();
        if cand.to_ascii_lowercase().starts_with("http://")
            || cand.to_ascii_lowercase().starts_with("https://")
        {
            return Some(cand.to_string());
        }
    }
    None
}

fn parse_picgo_json(text: &str) -> Option<String> {
    let data = serde_json::from_str::<Value>(text).ok()?;
    if data.get("success")?.as_bool()? {
        data.get("imgUrl")
            .and_then(Value::as_str)
            .or_else(|| data.get("result")?.as_array()?.last()?.as_str())
            .or_else(|| data.get("url").and_then(Value::as_str))
            .map(str::to_owned)
    } else {
        None
    }
}

pub(crate) fn truncate_chars(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

fn upload_by_picgo(local_path: &str) -> Result<String, String> {
    if local_path.contains(['\0', '\r', '\n']) {
        return Err("Invalid image path".to_string());
    }
    let cmd_path = find_executable("picgo", None, &[])
        .ok_or_else(|| "PicGo command not found in PATH".to_string())?;
    let mut c = Command::new(&cmd_path);
    c.args(["u", local_path]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let output = upload_command_output(c)?;

    if !output.status.success() {
        let err_s = String::from_utf8_lossy(&output.stderr);
        let out_s = String::from_utf8_lossy(&output.stdout);
        return Err(format!("PicGo upload failed: {}\n{}", err_s, out_s));
    }

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    parse_picgo_output(&combined).ok_or_else(|| {
        format!(
            "PicGo upload error: cannot parse output\n{}",
            truncate_chars(&combined, 400)
        )
    })
}

fn upload_by_cli(cli_script: &str, local_path: &str) -> Result<String, String> {
    if cli_script.trim().is_empty() {
        return Err("CLI script is not configured".into());
    }
    let mut c = Command::new(cli_script);
    c.arg(local_path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let output = upload_command_output(c)?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn upload_command_output(mut command: Command) -> Result<Output, String> {
    let mut stdout = tempfile::tempfile().map_err(|e| e.to_string())?;
    let mut stderr = tempfile::tempfile().map_err(|e| e.to_string())?;
    command
        .stdin(Stdio::null())
        .stdout(stdout.try_clone().map_err(|e| e.to_string())?)
        .stderr(stderr.try_clone().map_err(|e| e.to_string())?);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(30);
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(crate::i18n::t("images.errors.uploadTimeout"));
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let tail = |file: &mut std::fs::File| -> std::io::Result<Vec<u8>> {
        let start = file.metadata()?.len().saturating_sub(65_536);
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::new();
        file.take(65_536).read_to_end(&mut bytes)?;
        Ok(bytes)
    };
    Ok(Output {
        status,
        stdout: tail(&mut stdout).map_err(|e| e.to_string())?,
        stderr: tail(&mut stderr).map_err(|e| e.to_string())?,
    })
}

async fn upload_by_picgo_app(path: &Path) -> Result<String, String> {
    let body = serde_json::json!({ "list": [crate::filesystem::clean_path_string(path)] });
    let response = PICGO_CLIENT
        .post("http://127.0.0.1:36677/upload")
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body.to_string())
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| format!("PicGo server: {e}"))?;
    let text = response.text().await.map_err(|e| e.to_string())?;
    parse_picgo_output(&text)
        .ok_or_else(|| format!("PicGo server upload failed: {}", truncate_chars(&text, 400)))
}

pub async fn upload_from_path(path: PathBuf, prefs: UploadPreferences) -> Result<String, String> {
    if !is_image_file(&crate::filesystem::clean_path_string(&path)) {
        return Err(crate::i18n::t("images.errors.notLocalImage"));
    }
    let url = if prefs.current_uploader == "picgoApp" {
        upload_by_picgo_app(&path).await?
    } else {
        tokio::task::spawn_blocking(move || {
            let path = crate::filesystem::clean_path_string(&path);
            match prefs.current_uploader.as_str() {
                "picgo" => upload_by_picgo(&path),
                "cliScript" => upload_by_cli(&prefs.cli_script, &path),
                other => Err(format!("Unsupported uploader: {other}")),
            }
        })
        .await
        .map_err(|e| e.to_string())??
    };
    checked_upload_url(&url)
}

fn checked_upload_url(raw: &str) -> Result<String, String> {
    let value = raw.trim();
    let url =
        url::Url::parse(value).map_err(|_| crate::i18n::t("images.errors.invalidUploadUrl"))?;
    if value.contains(['\r', '\n'])
        || !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
    {
        return Err(crate::i18n::t("images.errors.invalidUploadUrl"));
    }
    Ok(url.to_string())
}

pub async fn test_upload(prefs: UploadPreferences) -> Result<String, String> {
    let dir = TempDir::with_prefix("mymark-upload-test-").map_err(|e| e.to_string())?;
    let path = dir.path().join("mymark-upload-test.png");
    image::RgbaImage::from_pixel(2, 2, image::Rgba([66, 115, 201, 255]))
        .save(&path)
        .map_err(|e| e.to_string())?;
    upload_from_path(path, prefs).await
}

pub async fn handle_upload(req: UploadRequest) -> Result<String, String> {
    if req.is_path {
        let image_rel = req
            .image
            .as_str()
            .ok_or_else(|| "Invalid image path".to_string())?;
        let base_dir = Path::new(&req.pathname)
            .parent()
            .unwrap_or_else(|| Path::new(""));
        let resolved = base_dir.join(image_rel);
        let resolved_str = resolved.to_string_lossy();
        if !is_image_file(&resolved_str) {
            return Ok(image_rel.to_string());
        }
        return upload_from_path(resolved, req.preferences).await;
    }

    let name = req.image.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let suffix = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{}", e))
        .unwrap_or_default();

    let mut bytes = Vec::new();
    if let Some(arr) = req.image.get("data").and_then(|v| v.as_array()) {
        for v in arr {
            if let Some(b) = v.as_u64() {
                bytes.push(b as u8);
            }
        }
    }

    let tmp_dir = TempDir::with_prefix("marktext-upload-").map_err(|e| e.to_string())?;
    let ts = chrono::Utc::now().timestamp_millis();
    let tmp_path = tmp_dir.path().join(format!("{}{}", ts, suffix));
    std::fs::write(&tmp_path, &bytes).map_err(|e| e.to_string())?;
    upload_from_path(tmp_path, req.preferences).await
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn truncate_chars_handles_multibyte_cjk_without_panic() {
        // 200 CJK chars = 600 bytes (> 400 bytes, <= 400 chars); old byte-slice would panic on byte 400.
        let cjk = "上传失败错误日志：图片太大无法处理！".repeat(30);
        let truncated = truncate_chars(&cjk, 400);
        assert_eq!(truncated.chars().count(), 400);
        assert!(cjk.starts_with(&truncated));

        let short = "中文成功";
        assert_eq!(truncate_chars(short, 400), short);
    }

    #[test]
    fn picgo_server_and_custom_commands_must_produce_a_web_url() {
        let result =
            parse_picgo_output(r#"{"success":true,"result":["https://example.test/p.png"]}"#)
                .unwrap();
        assert_eq!(
            checked_upload_url(&result).unwrap(),
            "https://example.test/p.png"
        );
        assert!(checked_upload_url("file:///tmp/local.png").is_err());
        assert!(checked_upload_url("https://example.test/p.png\nmore output").is_err());
    }

    pub(crate) fn fake_uploader(dir: &Path) -> UploadPreferences {
        #[cfg(windows)]
        let (name, script) = ("fake uploader.cmd", "@echo off\r\nif not exist \"%~1\" exit /b 1\r\necho https://example.test/mymark.png\r\n");
        #[cfg(not(windows))]
        let (name, script) = (
            "fake uploader.sh",
            "#!/bin/sh\n[ -s \"$1\" ] || exit 1\nprintf '%s\\n' https://example.test/mymark.png\n",
        );
        let path = dir.join(name);
        std::fs::write(&path, script).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        UploadPreferences {
            current_uploader: "cliScript".to_owned(),
            cli_script: crate::filesystem::clean_path_string(&path),
        }
    }

    #[tokio::test]
    async fn test_upload_uses_a_generated_file_and_the_configured_provider() {
        let dir = TempDir::new().unwrap();
        let result = test_upload(fake_uploader(dir.path())).await.unwrap();
        assert_eq!(result, "https://example.test/mymark.png");
    }
}
