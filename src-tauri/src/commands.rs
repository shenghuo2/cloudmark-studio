use chrono::Local;
use std::borrow::Cow;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::State;

use crate::config::{AppConfig, CompressConfig, DecodeConfig, OssConfig, WatermarkConfig};
use crate::imm::client::ImmClient;
use crate::oss::client::OssClient;
use crate::watermark::encode;

/// Shared app state managed by Tauri.
pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub http: reqwest::Client,
    #[cfg(target_os = "linux")]
    pub clipboard: Mutex<Option<arboard::Clipboard>>,
}

const DEFAULT_RENAME_TEMPLATE: &str = "{date}-{name}-watermarked-{n}";
static OUTPUT_SEQUENCE: AtomicU64 = AtomicU64::new(1);

fn short_hex_id() -> String {
    uuid::Uuid::new_v4()
        .simple()
        .to_string()
        .chars()
        .take(8)
        .collect()
}

fn sanitize_filename_component(value: &str) -> String {
    let sanitized: String = value
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            _ => ch,
        })
        .collect();
    let sanitized = sanitized.trim();
    if sanitized.is_empty() || sanitized.chars().all(|ch| ch == '.') {
        "image".to_string()
    } else {
        sanitized.to_string()
    }
}

fn normalized_source_file_name(source_name: &str) -> String {
    let fallback_name = "image";
    let file_name = Path::new(source_name)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(fallback_name);
    let file_path = Path::new(file_name);
    let source_stem = file_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or(fallback_name);
    let source_ext = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .filter(|ext| !ext.trim().is_empty())
        .map(|ext| format!(".{}", ext))
        .unwrap_or_default();

    format!("{}{}", sanitize_filename_component(source_stem), source_ext)
}

fn output_file_name_from_template(template: &str, source_name: &str) -> String {
    let fallback_name = "image";
    let file_name = Path::new(source_name)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(fallback_name);
    let file_path = Path::new(file_name);
    let source_stem = file_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or(fallback_name);
    let source_ext = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .filter(|ext| !ext.trim().is_empty())
        .map(|ext| format!(".{}", ext))
        .unwrap_or_default();

    let now = Local::now();
    let sequence = OUTPUT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let short_id = short_hex_id();
    let template = if template.trim().is_empty() {
        DEFAULT_RENAME_TEMPLATE
    } else {
        template.trim()
    };

    let rendered = template
        .replace("{date}", &now.format("%Y%m%d").to_string())
        .replace("{time}", &now.format("%H%M%S").to_string())
        .replace("{datetime}", &now.format("%Y%m%d-%H%M%S").to_string())
        .replace("{name}", &sanitize_filename_component(source_stem))
        .replace("{n}", &sequence.to_string())
        .replace("{id}", &short_id);
    let rendered = sanitize_filename_component(&rendered);

    if !source_ext.is_empty() && rendered.to_lowercase().ends_with(&source_ext.to_lowercase()) {
        rendered
    } else {
        format!("{}{}", rendered, source_ext)
    }
}

async fn load_image_bytes(http: &reqwest::Client, image_source: &str) -> Result<Vec<u8>, String> {
    if image_source.starts_with("http://") || image_source.starts_with("https://") {
        let resp = http
            .get(image_source)
            .header("User-Agent", "CloudMark/0.1")
            .send()
            .await
            .map_err(|e| format!("下载图片失败: {}", e))?;

        if !resp.status().is_success() {
            return Err(format!("下载图片失败: HTTP {}", resp.status()));
        }

        resp.bytes()
            .await
            .map(|bytes| bytes.to_vec())
            .map_err(|e| format!("读取图片失败: {}", e))
    } else {
        tokio::fs::read(image_source)
            .await
            .map_err(|e| format!("读取图片文件失败: {}", e))
    }
}

fn sanitize_download_file_name(value: &str) -> String {
    let fallback = "downloaded-image";
    let candidate = Path::new(value)
        .file_name()
        .and_then(|name| name.to_str())
        .map(sanitize_filename_component)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| fallback.to_string());

    if candidate == "." || candidate == ".." {
        fallback.to_string()
    } else {
        candidate
    }
}

fn resolve_download_target(save_path: &str) -> Result<PathBuf, String> {
    let download_dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "无法确定下载目录".to_string())?;
    let requested = Path::new(save_path);

    if requested
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("保存路径不能包含上级目录".to_string());
    }

    let file_name = sanitize_download_file_name(save_path);
    let target = download_dir.join(file_name);
    Ok(target)
}

// ── Config commands ──────────────────────────────────────────────────

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    let config = state.config.lock().map_err(|e| e.to_string())?;
    Ok(config.clone())
}

#[tauri::command]
pub fn save_oss_config(state: State<'_, AppState>, oss: OssConfig) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|e| e.to_string())?;
    config.oss = Some(oss.normalized());
    config.save().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn save_watermark_config(
    state: State<'_, AppState>,
    watermark: WatermarkConfig,
) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|e| e.to_string())?;
    config.watermark = watermark;
    config.save().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn save_compress_config(
    state: State<'_, AppState>,
    compress: CompressConfig,
) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|e| e.to_string())?;
    config.compress = compress;
    config.save().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn save_decode_config(
    state: State<'_, AppState>,
    decode: DecodeConfig,
) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|e| e.to_string())?;
    config.decode = decode;
    config.save().map_err(|e| e.to_string())?;
    Ok(())
}

fn is_supported_image_path(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    matches!(
        path.extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp" | "bmp" | "tiff" | "tif" | "avif")
    )
}

enum ClipboardImagePayload {
    FilePaths(Vec<PathBuf>),
    Rgba {
        width: u32,
        height: u32,
        bytes: Vec<u8>,
    },
    Empty,
}

fn read_clipboard_payload(
    clipboard: &mut arboard::Clipboard,
) -> Result<ClipboardImagePayload, String> {
    if let Ok(paths) = clipboard.get().file_list() {
        let valid: Vec<PathBuf> = paths
            .into_iter()
            .filter(|path| is_supported_image_path(path))
            .collect();
        if !valid.is_empty() {
            return Ok(ClipboardImagePayload::FilePaths(valid));
        }
    }

    match clipboard.get_image() {
        Ok(img) => Ok(ClipboardImagePayload::Rgba {
            width: img.width as u32,
            height: img.height as u32,
            bytes: img.bytes.into_owned(),
        }),
        Err(arboard::Error::ContentNotAvailable) => Ok(ClipboardImagePayload::Empty),
        Err(e) => Err(format!("读取系统剪贴板图片失败: {}", e)),
    }
}

async fn run_with_clipboard<T, F>(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    op: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&mut arboard::Clipboard) -> Result<T, String> + Send + 'static,
{
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        let mut clipboard_guard = state.clipboard.lock().map_err(|e| e.to_string())?;
        if clipboard_guard.is_none() {
            *clipboard_guard = Some(
                arboard::Clipboard::new().map_err(|e| format!("打开系统剪贴板失败: {}", e))?,
            );
        }
        let clipboard = clipboard_guard
            .as_mut()
            .ok_or_else(|| "剪贴板不可用".to_string())?;
        op(clipboard)
    }

    #[cfg(target_os = "macos")]
    {
        let _ = state;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let result = arboard::Clipboard::new()
                .map_err(|e| format!("打开系统剪贴板失败: {}", e))
                .and_then(|mut clipboard| op(&mut clipboard));
            let _ = tx.send(result);
        })
        .map_err(|e| format!("调度主线程剪贴板任务失败: {}", e))?;

        rx.await
            .map_err(|_| "剪贴板主线程任务意外中断".to_string())?
    }

    #[cfg(all(not(target_os = "linux"), not(target_os = "macos")))]
    {
        let _ = (app, state);
        tokio::task::spawn_blocking(move || {
            let mut clipboard =
                arboard::Clipboard::new().map_err(|e| format!("打开系统剪贴板失败: {}", e))?;
            op(&mut clipboard)
        })
        .await
        .map_err(|e| format!("剪贴板任务执行失败: {}", e))?
    }
}

#[tauri::command]
pub async fn copy_image_to_clipboard(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    image_source: String,
) -> Result<(), String> {
    let bytes = load_image_bytes(&state.http, &image_source).await?;
    let image = tokio::task::spawn_blocking(move || {
        let decoded = image::load_from_memory(&bytes)
            .map_err(|e| format!("解析图片失败: {}", e))?
            .to_rgba8();
        let (width, height) = decoded.dimensions();
        Ok::<_, String>(arboard::ImageData {
            width: width as usize,
            height: height as usize,
            bytes: Cow::Owned(decoded.into_raw()),
        })
    })
    .await
    .map_err(|e| format!("处理图片失败: {}", e))??;

    run_with_clipboard(&app, &state, move |clipboard| {
        clipboard
            .set_image(image)
            .map_err(|e| format!("写入系统剪贴板失败: {}", e))
    })
    .await
}

#[tauri::command]
pub async fn copy_text_to_clipboard(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    text: String,
) -> Result<(), String> {
    run_with_clipboard(&app, &state, move |clipboard| {
        clipboard
            .set_text(text)
            .map_err(|e| format!("写入系统剪贴板失败: {}", e))
    })
    .await
}

#[tauri::command]
pub async fn read_clipboard_images_to_temp(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    match run_with_clipboard(&app, &state, read_clipboard_payload).await? {
        ClipboardImagePayload::Empty => Ok(Vec::new()),
        ClipboardImagePayload::FilePaths(paths) => Ok(paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect()),
        ClipboardImagePayload::Rgba {
            width,
            height,
            bytes,
        } => {
            let dest_path = tokio::task::spawn_blocking(move || -> Result<PathBuf, String> {
                let rgba = image::RgbaImage::from_raw(width, height, bytes)
                    .ok_or_else(|| "剪贴板图片数据尺寸无效".to_string())?;
                let mut png_bytes = Vec::new();
                let encoder = image::codecs::png::PngEncoder::new(&mut png_bytes);
                rgba.write_with_encoder(encoder)
                    .map_err(|e| format!("编码剪贴板图片失败: {}", e))?;

                let temp_dir = std::env::temp_dir().join("cloudmark-paste");
                std::fs::create_dir_all(&temp_dir)
                    .map_err(|e| format!("创建临时目录失败: {}", e))?;
                let dest = temp_dir.join(format!("pasted-{}.png", uuid::Uuid::new_v4()));
                std::fs::write(&dest, png_bytes)
                    .map_err(|e| format!("写入临时文件失败: {}", e))?;
                Ok(dest)
            })
            .await
            .map_err(|e| format!("处理剪贴板图片失败: {}", e))??;

            Ok(vec![dest_path.to_string_lossy().to_string()])
        }
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("仅支持打开 http/https 链接".to_string());
    }

    #[cfg(target_os = "macos")]
    let spawn_result = std::process::Command::new("open").arg(trimmed).spawn();

    #[cfg(target_os = "linux")]
    let spawn_result = std::process::Command::new("xdg-open").arg(trimmed).spawn();

    #[cfg(target_os = "windows")]
    let spawn_result = std::process::Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .spawn();

    spawn_result
        .map(|_| ())
        .map_err(|e| format!("打开外部链接失败: {}", e))
}

// ── OSS commands ─────────────────────────────────────────────────────

#[derive(serde::Serialize)]
pub struct UploadResult {
    pub object_key: String,
    pub url: String,
    pub preview_url: String,
}

#[tauri::command]
pub async fn test_oss_connection(
    state: State<'_, AppState>,
    oss: OssConfig,
) -> Result<String, String> {
    let normalized = oss.normalized();
    if normalized.access_key_id.is_empty()
        || normalized.access_key_secret.is_empty()
        || normalized.endpoint.is_empty()
        || normalized.bucket.is_empty()
        || normalized.region.is_empty()
    {
        return Err("请填写完整的 OSS 连接信息后再测试".to_string());
    }

    let bucket = normalized.bucket.clone();
    let client = OssClient::with_http(normalized, state.http.clone());
    client
        .list_objects(Some(""), Some("/"), None, Some(1))
        .await
        .map_err(|e| format!("连接测试失败: {}", e))?;

    Ok(format!("连接成功（Bucket: {}）", bucket))
}

#[tauri::command]
pub async fn upload_to_oss(
    state: State<'_, AppState>,
    file_path: String,
    object_key: Option<String>,
) -> Result<UploadResult, String> {
    let config = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
            .normalized()
    };

    let path = PathBuf::from(&file_path);
    if !path.is_file() {
        return Err(format!("File not found: {}", file_path));
    }

    // Generate object key if not provided
    let key = object_key.unwrap_or_else(|| {
        let prefix = config.path_prefix.as_deref().unwrap_or("");
        let filename = normalized_source_file_name(&file_path);
        let short_id = short_hex_id();
        format!("{}{}-{}", prefix, short_id, filename)
    });

    let client = OssClient::with_http(config, state.http.clone());
    let uploaded_key = client
        .upload_file(&path, &key)
        .await
        .map_err(|e| e.to_string())?;

    let url = client.public_url(&uploaded_key);
    let preview_url = client.presigned_get_url(&uploaded_key, 3600);
    Ok(UploadResult {
        object_key: uploaded_key,
        url,
        preview_url,
    })
}

#[tauri::command]
pub async fn list_oss_objects(
    state: State<'_, AppState>,
    prefix: Option<String>,
    continuation_token: Option<String>,
    delimiter: Option<String>,
    max_keys: Option<u32>,
) -> Result<crate::oss::client::ListObjectsResult, String> {
    let oss_config = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
    };

    let normalized_prefix = prefix
        .unwrap_or_default()
        .trim()
        .trim_start_matches('/')
        .to_string();
    let normalized_prefix = if normalized_prefix.is_empty() {
        String::new()
    } else if normalized_prefix.ends_with('/') {
        normalized_prefix
    } else {
        format!("{}/", normalized_prefix)
    };

    let client = OssClient::with_http(oss_config, state.http.clone());
    client
        .list_objects(
            Some(normalized_prefix.as_str()),
            delimiter.as_deref(),
            continuation_token.as_deref(),
            max_keys,
        )
        .await
        .map_err(|e| format!("List OSS objects failed: {}", e))
}

// ── Watermark commands ───────────────────────────────────────────────

#[derive(serde::Serialize)]
pub struct WatermarkResult {
    pub source_key: String,
    pub output_key: String,
    pub url: String,
    pub preview_url: String,
    pub source_deleted: bool,
    pub cleanup_error: Option<String>,
}

/// Upload a local image to OSS, add blind watermark, and return the result.
///
/// Flow:
/// 1. Upload original image to OSS (temp key)
/// 2. Call blind watermark API to create watermarked copy
/// 3. Optionally delete the temp original
/// 4. Return the watermarked image URL
#[tauri::command]
pub async fn add_watermark(
    state: State<'_, AppState>,
    file_path: Option<String>,
    object_key: Option<String>,
    watermark_text: Option<String>,
    strength: Option<String>,
    quality: Option<u8>,
    source_name: Option<String>,
    keep_original: Option<bool>,
) -> Result<WatermarkResult, String> {
    let (oss_config, wm_config) = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        let oss = cfg
            .oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
            .normalized();
        (oss, cfg.watermark.clone())
    };

    let text = watermark_text.unwrap_or(wm_config.content.clone());
    let str_val = strength.unwrap_or(wm_config.strength.clone());
    let q = quality.or(wm_config.quality);

    // Validate
    encode::validate_watermark_text(&text).map_err(|e| e.to_string())?;
    encode::validate_strength(&str_val).map_err(|e| e.to_string())?;
    if let Some(q_val) = q {
        encode::validate_quality(q_val).map_err(|e| e.to_string())?;
    }

    let client = OssClient::with_http(oss_config.clone(), state.http.clone());
    let prefix = oss_config.path_prefix.as_deref().unwrap_or("");
    let short_id = short_hex_id();

    // Determine source_key: use existing object_key or upload local file
    let source_key = if let Some(key) = object_key {
        key
    } else if let Some(fp) = &file_path {
        let path = PathBuf::from(fp);
        if !path.is_file() {
            return Err(format!("File not found: {}", fp));
        }
        let filename = normalized_source_file_name(fp);
        let key = format!("{}__tmp/{}-{}", prefix, short_id, filename);
        client
            .upload_file(&path, &key)
            .await
            .map_err(|e| format!("Upload failed: {}", e))?;
        key
    } else {
        return Err("Either file_path or object_key must be provided".to_string());
    };

    let source_name = source_name
        .filter(|name| !name.trim().is_empty())
        .or_else(|| {
            file_path.as_ref().and_then(|path| {
                Path::new(path)
                    .file_name()
                    .and_then(|name| name.to_str())
                    .map(|name| name.to_string())
            })
        })
        .unwrap_or_else(|| source_key.split('/').last().unwrap_or(&source_key).to_string());
    let output_filename = if wm_config.rename_template_enabled {
        output_file_name_from_template(&wm_config.rename_template, &source_name)
    } else {
        format!("{}-{}", short_id, normalized_source_file_name(&source_name))
    };
    let output_key = format!("{}watermarked/{}", prefix, output_filename);

    // Add blind watermark
    let output = client
        .add_blind_watermark(&source_key, &output_key, &text, &str_val, q)
        .await
        .map_err(|e| format!("Watermark failed: {}", e))?;

    // Cleanup temp original only after watermarking succeeds
    let (source_deleted, cleanup_error) = if keep_original == Some(false) {
        match client.delete(&source_key).await {
            Ok(()) => (true, None),
            Err(e) => (false, Some(format!("原图自动删除失败: {}", e))),
        }
    } else {
        (false, None)
    };

    let url = client.public_url(&output);
    let preview_url = client.presigned_get_url(&output, 3600);

    Ok(WatermarkResult {
        source_key,
        output_key: output,
        url,
        preview_url,
        source_deleted,
        cleanup_error,
    })
}

/// Download a watermarked image from OSS to local filesystem.
#[tauri::command]
pub async fn download_from_oss(
    state: State<'_, AppState>,
    object_key: String,
    save_path: String,
    save_as: Option<String>,
) -> Result<String, String> {
    let oss_config = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
    };

    let target = if let Some(dest) = save_as.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(dest);
        if p.components().any(|c| matches!(c, Component::ParentDir)) {
            return Err("保存路径不能包含上级目录".to_string());
        }
        p
    } else {
        resolve_download_target(&save_path)?
    };

    let client = OssClient::with_http(oss_config, state.http.clone());
    let data = client
        .download(&object_key)
        .await
        .map_err(|e| format!("Download failed: {}", e))?;

    if let Some(parent) = target.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to prepare download directory: {}", e))?;
    }

    tokio::fs::write(&target, &data)
        .await
        .map_err(|e| format!("Failed to save file: {}", e))?;

    Ok(target.to_string_lossy().to_string())
}

/// Delete an object from OSS.
#[tauri::command]
pub async fn delete_from_oss(
    state: State<'_, AppState>,
    object_key: String,
) -> Result<(), String> {
    let oss_config = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
    };

    let client = OssClient::with_http(oss_config, state.http.clone());
    client
        .delete(&object_key)
        .await
        .map_err(|e| format!("Delete failed: {}", e))?;

    Ok(())
}

// ── OSS rename command ──────────────────────────────────────────────

#[derive(serde::Serialize)]
pub struct RenameResult {
    pub new_key: String,
    pub url: String,
    pub preview_url: String,
}

#[tauri::command]
pub async fn rename_oss_object(
    state: State<'_, AppState>,
    object_key: String,
    new_name: String,
) -> Result<RenameResult, String> {
    let trimmed_name = new_name.trim();
    if trimmed_name.is_empty()
        || trimmed_name == "."
        || trimmed_name == ".."
        || trimmed_name.contains('/')
        || trimmed_name.contains('\\')
    {
        return Err("文件名不能为空且不能包含路径分隔符".to_string());
    }

    let oss_config = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        cfg.oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?
    };

    // Build new key: keep the same directory prefix, just change the filename
    let prefix = if let Some(pos) = object_key.rfind('/') {
        &object_key[..=pos]
    } else {
        ""
    };
    let new_key = format!("{}{}", prefix, trimmed_name);

    let client = OssClient::with_http(oss_config, state.http.clone());
    if new_key == object_key {
        return Ok(RenameResult {
            url: client.public_url(&new_key),
            preview_url: client.presigned_get_url(&new_key, 3600),
            new_key,
        });
    }

    client
        .copy_object(&object_key, &new_key)
        .await
        .map_err(|e| format!("复制失败: {}", e))?;
    client
        .delete(&object_key)
        .await
        .map_err(|e| format!("删除旧文件失败: {}", e))?;

    let url = client.public_url(&new_key);
    let preview_url = client.presigned_get_url(&new_key, 3600);
    Ok(RenameResult {
        new_key,
        url,
        preview_url,
    })
}

// ── Decode watermark commands ────────────────────────────────────────

#[derive(serde::Serialize)]
pub struct DecodeSubmitResult {
    pub task_id: String,
    pub request_id: String,
}

#[derive(serde::Serialize)]
pub struct DecodeResult {
    pub status: String,
    pub content: Option<String>,
    pub message: Option<String>,
}

/// Submit async decode blind watermark request.
/// The image must already be on OSS.
#[tauri::command]
pub async fn decode_watermark(
    state: State<'_, AppState>,
    object_key: String,
    strength: Option<String>,
    notify_topic: Option<String>,
) -> Result<DecodeSubmitResult, String> {
    let (oss_config, default_topic) = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        let oss = cfg
            .oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?;
        (oss, cfg.decode.notify_topic.clone())
    };

    let s = strength.unwrap_or_else(|| "low".to_string());
    let topic = notify_topic
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            let t = default_topic.trim();
            if t.is_empty() {
                "cloudmark-decode".to_string()
            } else {
                t.to_string()
            }
        });

    let client = OssClient::with_http(oss_config, state.http.clone());
    let result = client
        .decode_blind_watermark(&object_key, &s, &topic)
        .await
        .map_err(|e| format!("Decode request failed: {}", e))?;

    Ok(DecodeSubmitResult {
        task_id: result.task_id,
        request_id: result.request_id,
    })
}

/// Poll the decode watermark task result via IMM API.
#[tauri::command]
pub async fn get_decode_result(
    state: State<'_, AppState>,
    task_id: String,
    imm_project: Option<String>,
) -> Result<DecodeResult, String> {
    let (oss_config, default_project) = {
        let cfg = state.config.lock().map_err(|e| e.to_string())?;
        let oss = cfg
            .oss
            .clone()
            .ok_or_else(|| "OSS not configured".to_string())?;
        (oss, cfg.decode.imm_project.clone())
    };

    let project = imm_project
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            let p = default_project.trim();
            if p.is_empty() {
                "watermark-add".to_string()
            } else {
                p.to_string()
            }
        });
    let imm = ImmClient::with_http(oss_config, state.http.clone());

    let result = imm
        .get_decode_watermark_result(&project, &task_id)
        .await
        .map_err(|e| format!("Query failed: {}", e))?;

    Ok(DecodeResult {
        status: result.status.unwrap_or_default(),
        content: result.content,
        message: result.message,
    })
}

// ── URL download command ─────────────────────────────────────────────

#[tauri::command]
pub async fn download_url_to_temp(
    state: State<'_, AppState>,
    url: String,
) -> Result<String, String> {
    let resp = state
        .http
        .get(&url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .header("Accept", "image/*,*/*;q=0.8")
        .send()
        .await
        .map_err(|e| format!("下载失败: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("下载失败: HTTP {}", resp.status()));
    }

    // Verify content type is an image
    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    if !content_type.is_empty() && !content_type.starts_with("image/") {
        return Err(format!(
            "URL 返回的不是图片 (Content-Type: {})，请提供图片的直链",
            content_type
        ));
    }

    // Extract and sanitize filename from URL
    let url_path = url.split('?').next().unwrap_or(&url);
    let raw_filename = url_path.split('/').last().unwrap_or("image.png");
    let filename = normalized_source_file_name(raw_filename);

    let temp_dir = std::env::temp_dir().join("cloudmark-downloads");
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("创建临时目录失败: {}", e))?;

    let dest = temp_dir.join(format!("{}-{}", uuid::Uuid::new_v4(), filename));
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取响应失败: {}", e))?;

    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("写入临时文件失败: {}", e))?;

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn copy_file_to_path(source_path: String, dest_path: String) -> Result<String, String> {
    let src = PathBuf::from(source_path.trim());
    if !src.is_file() {
        return Err("源文件不存在".to_string());
    }

    let trimmed_dest = dest_path.trim();
    if trimmed_dest.is_empty() {
        return Err("目标路径不能为空".to_string());
    }

    let dest = PathBuf::from(trimmed_dest);
    if dest.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("保存路径不能包含上级目录".to_string());
    }

    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("创建保存目录失败: {}", e))?;
    }

    tokio::fs::copy(&src, &dest)
        .await
        .map_err(|e| format!("保存文件失败: {}", e))?;

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn save_pasted_image_to_temp(
    bytes: Vec<u8>,
    file_name: Option<String>,
    mime_type: Option<String>,
) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("剪贴板中没有图片数据".to_string());
    }

    let ext = file_name
        .as_deref()
        .and_then(|name| std::path::Path::new(name).extension().and_then(|ext| ext.to_str()))
        .map(|ext| ext.to_ascii_lowercase())
        .filter(|ext| {
            matches!(
                ext.as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "bmp" | "tiff" | "tif" | "gif" | "avif"
            )
        })
        .or_else(|| {
            mime_type.as_deref().and_then(|mime| match mime {
                "image/png" => Some("png".to_string()),
                "image/jpeg" => Some("jpg".to_string()),
                "image/webp" => Some("webp".to_string()),
                "image/bmp" => Some("bmp".to_string()),
                "image/tiff" => Some("tiff".to_string()),
                "image/gif" => Some("gif".to_string()),
                "image/avif" => Some("avif".to_string()),
                _ => None,
            })
        })
        .or_else(|| {
            image::guess_format(&bytes).ok().map(|format| match format {
                image::ImageFormat::Png => "png".to_string(),
                image::ImageFormat::Jpeg => "jpg".to_string(),
                image::ImageFormat::WebP => "webp".to_string(),
                image::ImageFormat::Bmp => "bmp".to_string(),
                image::ImageFormat::Tiff => "tiff".to_string(),
                image::ImageFormat::Gif => "gif".to_string(),
                image::ImageFormat::Avif => "avif".to_string(),
                _ => "png".to_string(),
            })
        })
        .unwrap_or_else(|| "png".to_string());

    let temp_dir = std::env::temp_dir().join("cloudmark-paste");
    tokio::fs::create_dir_all(&temp_dir)
        .await
        .map_err(|e| format!("创建临时目录失败: {}", e))?;

    let file_stem = file_name
        .as_deref()
        .and_then(|name| {
            std::path::Path::new(name)
                .file_stem()
                .and_then(|stem| stem.to_str())
        })
        .filter(|stem| !stem.is_empty())
        .unwrap_or("pasted-image");

    let dest = temp_dir.join(format!("{}-{}.{}", file_stem, uuid::Uuid::new_v4(), ext));
    tokio::fs::write(&dest, bytes)
        .await
        .map_err(|e| format!("写入临时文件失败: {}", e))?;

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn cleanup_temp_file(path: String) -> Result<bool, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Ok(false);
    }

    let target = trimmed.to_string();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let canonical_target = match std::fs::canonicalize(&target) {
            Ok(p) => p,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(format!("检查临时文件路径失败: {}", e)),
        };

        if !canonical_target.is_file() {
            return Ok(false);
        }

        let temp_base = std::env::temp_dir();
        let allowed_roots = [
            temp_base.join("cloudmark-paste"),
            temp_base.join("cloudmark-downloads"),
        ];

        let is_allowed_temp = allowed_roots.iter().any(|root| {
            std::fs::canonicalize(root)
                .map(|canonical_root| canonical_target.starts_with(&canonical_root))
                .unwrap_or(false)
        });

        if !is_allowed_temp {
            return Ok(false);
        }

        match std::fs::remove_file(&canonical_target) {
            Ok(()) => Ok(true),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(e) => Err(format!("删除临时文件失败: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("清理临时文件任务失败: {}", e))?
}

// ── Image compression commands ───────────────────────────────────────

#[tauri::command]
pub fn get_temp_dir() -> String {
    let dir = std::env::temp_dir().join("cloudmark-compress");
    let _ = std::fs::create_dir_all(&dir);
    dir.to_string_lossy().to_string()
}

#[tauri::command]
pub async fn get_image_info(path: String) -> Result<crate::imaging::compress::ImageInfo, String> {
    tokio::task::spawn_blocking(move || {
        crate::imaging::compress::get_image_info(&path)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
    .map_err(|e| format!("Failed to read image info: {}", e))
}

#[tauri::command]
pub async fn compress_image(
    input_path: String,
    output_dir: Option<String>,
    format: String,
    quality: u8,
    png_level: Option<u8>,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<crate::imaging::compress::CompressResult, String> {
    log::info!(
        "compress_image: path={}, format={}, quality={}, png_level={:?}, resize={}x{}",
        input_path, format, quality, png_level,
        width.unwrap_or(0), height.unwrap_or(0)
    );
    tokio::task::spawn_blocking(move || {
        let opts = crate::imaging::compress::CompressOptions {
            format,
            quality,
            png_level,
            width,
            height,
        };
        crate::imaging::compress::compress_image(
            &input_path,
            output_dir.as_deref(),
            &opts,
        )
    })
    .await
    .map_err(|e| format!("Task join error (panic?): {}", e))?
    .map_err(|e| format!("Compression failed: {}", e))
}
