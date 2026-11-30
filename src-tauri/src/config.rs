use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OssConfig {
    pub access_key_id: String,
    pub access_key_secret: String,
    pub endpoint: String,
    pub bucket: String,
    pub region: String,
    /// Optional path prefix for uploaded objects, e.g. "images/"
    pub path_prefix: Option<String>,
    /// Optional custom domain for generating URLs
    pub custom_domain: Option<String>,
}

fn strip_url_scheme_and_slashes(value: &str) -> String {
    let trimmed = value.trim();
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    without_scheme.trim_matches('/').to_string()
}

impl OssConfig {
    pub fn normalized(mut self) -> Self {
        self.access_key_id = self.access_key_id.trim().to_string();
        self.access_key_secret = self.access_key_secret.trim().to_string();
        self.endpoint = strip_url_scheme_and_slashes(&self.endpoint);
        self.bucket = self.bucket.trim().to_string();
        self.region = self.region.trim().to_string();

        self.path_prefix = self
            .path_prefix
            .as_deref()
            .map(|p| p.trim().trim_start_matches('/').to_string())
            .filter(|p| !p.is_empty())
            .map(|p| if p.ends_with('/') { p } else { format!("{}/", p) });

        self.custom_domain = self
            .custom_domain
            .as_deref()
            .map(strip_url_scheme_and_slashes)
            .filter(|d| !d.is_empty());

        self
    }
}

fn default_rename_template() -> String {
    "{date}-{name}-watermarked-{n}".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatermarkConfig {
    pub content: String,
    /// low | medium | high
    pub strength: String,
    /// 70-100, only for JPEG output
    pub quality: Option<u8>,
    /// Whether to apply rename template to watermarked output
    #[serde(default)]
    pub rename_template_enabled: bool,
    /// File name template for watermarked output, e.g. {date}-{name}-watermarked-{n}
    #[serde(default = "default_rename_template")]
    pub rename_template: String,
    /// Whether to auto-delete the uploaded source image on OSS after watermarking succeeds
    #[serde(default = "default_true")]
    pub auto_delete_source: bool,
}

impl Default for WatermarkConfig {
    fn default() -> Self {
        Self {
            content: String::new(),
            strength: "low".to_string(),
            quality: Some(90),
            rename_template_enabled: false,
            rename_template: default_rename_template(),
            auto_delete_source: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompressConfig {
    /// Whether to auto-save compressed result next to the original file
    pub auto_save: bool,
}

impl Default for CompressConfig {
    fn default() -> Self {
        Self { auto_save: false }
    }
}

fn default_imm_project() -> String {
    "watermark-add".to_string()
}

fn default_notify_topic() -> String {
    "cloudmark-decode".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecodeConfig {
    /// Whether to auto-delete OSS file after decode completes
    #[serde(default = "default_true")]
    pub auto_delete: bool,
    /// IMM project name for querying decode tasks
    #[serde(default = "default_imm_project")]
    pub imm_project: String,
    /// MNS notify topic for async decode tasks
    #[serde(default = "default_notify_topic")]
    pub notify_topic: String,
}

impl Default for DecodeConfig {
    fn default() -> Self {
        Self {
            auto_delete: true,
            imm_project: default_imm_project(),
            notify_topic: default_notify_topic(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub oss: Option<OssConfig>,
    pub watermark: WatermarkConfig,
    #[serde(default)]
    pub compress: CompressConfig,
    #[serde(default)]
    pub decode: DecodeConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            oss: None,
            watermark: WatermarkConfig::default(),
            compress: CompressConfig::default(),
            decode: DecodeConfig::default(),
        }
    }
}

impl AppConfig {
    pub fn config_path() -> anyhow::Result<PathBuf> {
        let dir = dirs::config_dir()
            .ok_or_else(|| anyhow::anyhow!("Cannot find config directory"))?
            .join("cloudmark-studio");
        std::fs::create_dir_all(&dir)?;
        Ok(dir.join("config.json"))
    }

    pub fn load() -> anyhow::Result<Self> {
        let path = Self::config_path()?;
        if path.exists() {
            let content = std::fs::read_to_string(&path)?;
            Ok(serde_json::from_str(&content)?)
        } else {
            Ok(Self::default())
        }
    }

    pub fn save(&self) -> anyhow::Result<()> {
        let path = Self::config_path()?;
        let content = serde_json::to_string_pretty(self)?;
        std::fs::write(&path, content)?;
        Ok(())
    }
}
