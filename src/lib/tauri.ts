import { invoke } from "@tauri-apps/api/core";

// ── Types ────────────────────────────────────────────────────────────

export interface OssConfig {
  access_key_id: string;
  access_key_secret: string;
  endpoint: string;
  bucket: string;
  region: string;
  path_prefix: string | null;
  custom_domain: string | null;
}

export interface WatermarkConfig {
  content: string;
  strength: string;
  quality: number | null;
  rename_template_enabled: boolean;
  rename_template: string;
  auto_delete_source: boolean;
}

export interface CompressConfig {
  auto_save: boolean;
}

export interface DecodeConfig {
  auto_delete: boolean;
  imm_project: string;
  notify_topic: string;
}

export interface AppConfig {
  oss: OssConfig | null;
  watermark: WatermarkConfig;
  compress: CompressConfig;
  decode: DecodeConfig;
}

export interface UploadResult {
  object_key: string;
  url: string;
  preview_url: string;
}

export interface WatermarkResult {
  source_key: string;
  output_key: string;
  url: string;
  preview_url: string;
  source_deleted: boolean;
  cleanup_error?: string | null;
}

export interface DecodeSubmitResult {
  task_id: string;
  request_id: string;
}

export interface DecodeResult {
  status: string;
  content: string | null;
  message: string | null;
}

export interface OssObjectEntry {
  key: string;
  name: string;
  size: number;
  last_modified: string | null;
  url: string;
  preview_url: string;
}

export interface OssPrefixEntry {
  prefix: string;
  name: string;
}

export interface ListOssObjectsResult {
  prefix: string;
  objects: OssObjectEntry[];
  prefixes: OssPrefixEntry[];
  next_continuation_token: string | null;
  is_truncated: boolean;
}

export interface OssObjectRef {
  objectKey: string;
  name: string;
  url: string;
  previewUrl?: string;
}

// ── Config API ───────────────────────────────────────────────────────

export async function getConfig(): Promise<AppConfig> {
  return invoke("get_config");
}

export async function saveOssConfig(oss: OssConfig): Promise<void> {
  return invoke("save_oss_config", { oss });
}

export async function testOssConnection(oss: OssConfig): Promise<string> {
  return invoke("test_oss_connection", { oss });
}

export async function saveWatermarkConfig(
  watermark: WatermarkConfig
): Promise<void> {
  return invoke("save_watermark_config", { watermark });
}

export async function saveCompressConfig(
  compress: CompressConfig
): Promise<void> {
  return invoke("save_compress_config", { compress });
}

export async function saveDecodeConfig(
  decode: DecodeConfig
): Promise<void> {
  return invoke("save_decode_config", { decode });
}

export async function copyImageToClipboard(imageSource: string): Promise<void> {
  return invoke("copy_image_to_clipboard", { imageSource });
}

export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await invoke("copy_text_to_clipboard", { text });
  } catch (err) {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    throw err;
  }
}

export async function readClipboardImagesToTemp(): Promise<string[]> {
  return invoke("read_clipboard_images_to_temp");
}

export async function openExternalUrl(url: string): Promise<void> {
  return invoke("open_external_url", { url });
}

// ── OSS API ──────────────────────────────────────────────────────────

export async function uploadToOss(
  filePath: string,
  objectKey?: string
): Promise<UploadResult> {
  return invoke("upload_to_oss", {
    filePath,
    objectKey: objectKey ?? null,
  });
}

export async function listOssObjects(opts?: {
  prefix?: string;
  continuationToken?: string;
  delimiter?: string;
  maxKeys?: number;
}): Promise<ListOssObjectsResult> {
  return invoke("list_oss_objects", {
    prefix: opts?.prefix ?? null,
    continuationToken: opts?.continuationToken ?? null,
    delimiter: opts?.delimiter ?? "/",
    maxKeys: opts?.maxKeys ?? 200,
  });
}

export async function downloadFromOss(
  objectKey: string,
  savePath: string,
  saveAs?: string
): Promise<string> {
  return invoke("download_from_oss", {
    objectKey,
    savePath,
    saveAs: saveAs ?? null,
  });
}

export async function copyFileToPath(
  sourcePath: string,
  destPath: string
): Promise<string> {
  return invoke("copy_file_to_path", { sourcePath, destPath });
}

export async function deleteFromOss(objectKey: string): Promise<void> {
  return invoke("delete_from_oss", { objectKey });
}

// ── OSS Rename API ──────────────────────────────────────────────────

export interface RenameResult {
  new_key: string;
  url: string;
  preview_url: string;
}

export async function renameOssObject(
  objectKey: string,
  newName: string
): Promise<RenameResult> {
  return invoke("rename_oss_object", { objectKey, newName });
}

// ── Watermark API ────────────────────────────────────────────────────

export async function addWatermark(
  opts: {
    filePath?: string;
    objectKey?: string;
    watermarkText?: string;
    strength?: string;
    quality?: number;
    sourceName?: string;
    keepOriginal?: boolean;
  }
): Promise<WatermarkResult> {
  return invoke("add_watermark", {
    filePath: opts.filePath ?? null,
    objectKey: opts.objectKey ?? null,
    watermarkText: opts.watermarkText ?? null,
    strength: opts.strength ?? null,
    quality: opts.quality ?? null,
    sourceName: opts.sourceName ?? null,
    keepOriginal: opts.keepOriginal ?? null,
  });
}

export async function decodeWatermark(
  objectKey: string,
  strength?: string,
  notifyTopic?: string
): Promise<DecodeSubmitResult> {
  return invoke("decode_watermark", {
    objectKey,
    strength: strength ?? null,
    notifyTopic: notifyTopic ?? null,
  });
}

export async function getDecodeResult(
  taskId: string,
  immProject?: string
): Promise<DecodeResult> {
  return invoke("get_decode_result", {
    taskId,
    immProject: immProject ?? null,
  });
}

// ── URL Download API ────────────────────────────────────────────────

export async function downloadUrlToTemp(url: string): Promise<string> {
  return invoke("download_url_to_temp", { url });
}

export async function savePastedImageToTemp(
  bytes: number[],
  opts?: {
    fileName?: string;
    mimeType?: string;
  }
): Promise<string> {
  return invoke("save_pasted_image_to_temp", {
    bytes,
    fileName: opts?.fileName ?? null,
    mimeType: opts?.mimeType ?? null,
  });
}

export async function cleanupTempFile(path: string): Promise<boolean> {
  return invoke("cleanup_temp_file", { path });
}

// ── Temp Dir API ───────────────────────────────────────────────────

export async function getTempDir(): Promise<string> {
  return invoke("get_temp_dir");
}

// ── Image Compression API ───────────────────────────────────────────

export interface ImageInfo {
  width: number;
  height: number;
  format: string;
  file_size: number;
}

export interface CompressResult {
  output_path: string;
  original_size: number;
  compressed_size: number;
  width: number;
  height: number;
  format: string;
}

export async function getImageInfo(path: string): Promise<ImageInfo> {
  return invoke("get_image_info", { path });
}

export async function compressImage(
  inputPath: string,
  opts: {
    format: string;
    quality: number;
    outputDir?: string;
    pngLevel?: number;
    width?: number;
    height?: number;
  }
): Promise<CompressResult> {
  return invoke("compress_image", {
    inputPath,
    outputDir: opts.outputDir ?? null,
    format: opts.format,
    quality: opts.quality,
    pngLevel: opts.pngLevel ?? null,
    width: opts.width ?? null,
    height: opts.height ?? null,
  });
}
