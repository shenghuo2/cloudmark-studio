import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Download,
  Folder,
  FolderOpen,
  ImageOff,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  Settings,
  Stamp,
  Trash2,
  X,
} from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  copyTextToClipboard,
  deleteFromOss,
  downloadFromOss,
  listOssObjects,
  renameOssObject,
  type ListOssObjectsResult,
  type OssObjectEntry,
  type OssObjectRef,
} from "../lib/tauri";
import { useToast } from "../lib/toastContext";

interface Props {
  ossConfigured: boolean;
  ossConfigKey?: string;
  onSendToWatermark: (items: OssObjectRef[]) => void;
  onSendToDecode: (items: OssObjectRef[]) => void;
  onOpenSettings?: () => void;
  active?: boolean;
}

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "bmp",
  "tiff",
  "avif",
  "gif",
  "svg",
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getMonth() + 1}/${date.getDate()} ${date
    .getHours()
    .toString()
    .padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

function parentPrefix(prefix: string): string {
  const trimmed = prefix.replace(/\/$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split("/");
  parts.pop();
  return parts.length > 0 ? `${parts.join("/")}/` : "";
}

function isPreviewableImage(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(ext);
}

function clampScale(value: number): number {
  return Math.min(5, Math.max(0.25, Number(value.toFixed(2))));
}

function mergePage(prev: ListOssObjectsResult, next: ListOssObjectsResult): ListOssObjectsResult {
  const prefixMap = new Map(prev.prefixes.map((item) => [item.prefix, item]));
  for (const item of next.prefixes) {
    prefixMap.set(item.prefix, item);
  }

  const objectMap = new Map(prev.objects.map((item) => [item.key, item]));
  for (const item of next.objects) {
    objectMap.set(item.key, item);
  }

  return {
    ...next,
    prefixes: Array.from(prefixMap.values()),
    objects: Array.from(objectMap.values()),
  };
}

function RemoteThumb({ url }: { url: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = !url || failedUrl === url;

  if (failed) {
    return (
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500">
        <ImageOff className="h-5 w-5" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt=""
      onError={() => setFailedUrl(url)}
      className="h-11 w-11 shrink-0 rounded-xl bg-zinc-100 object-cover dark:bg-zinc-800"
    />
  );
}

export default function OssBrowserPage({
  ossConfigured,
  ossConfigKey = "",
  onSendToWatermark,
  onSendToDecode,
  onOpenSettings,
  active = true,
}: Props) {
  const toast = useToast();
  const [data, setData] = useState<ListOssObjectsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyFailedKey, setCopyFailedKey] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<OssObjectEntry | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [renameTarget, setRenameTarget] = useState<OssObjectEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<OssObjectEntry | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [batchDeleteKeys, setBatchDeleteKeys] = useState<string[] | null>(null);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const loadedConfigKeyRef = useRef<string | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const currentPrefix = data?.prefix ?? "";

  const loadPrefix = useCallback(
    async (prefix: string, continuationToken?: string, append = false) => {
      if (!ossConfigured) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
        setSelectedKeys(new Set());
      }

      try {
        const result = await listOssObjects({
          prefix,
          continuationToken,
          delimiter: "/",
          maxKeys: 200,
        });
        setData((prev) =>
          append && prev ? mergePage(prev, result) : result
        );
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [ossConfigured]
  );

  useEffect(() => {
    if (!ossConfigured) {
      loadedConfigKeyRef.current = null;
      return;
    }
    if (active && loadedConfigKeyRef.current !== ossConfigKey) {
      loadedConfigKeyRef.current = ossConfigKey;
      void loadPrefix("");
    }
  }, [active, loadPrefix, ossConfigKey, ossConfigured]);

  useEffect(() => {
    if (!previewItem && !renameTarget && !deleteTarget && !batchDeleteKeys) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busyKey !== null || batchDeleting) return;
      if (renameTarget) {
        setRenameTarget(null);
      } else if (deleteTarget) {
        setDeleteTarget(null);
      } else if (batchDeleteKeys) {
        setBatchDeleteKeys(null);
      } else if (previewItem) {
        setPreviewItem(null);
        setPreviewScale(1);
      }
    };

    const originalOverflow = document.body.style.overflow;
    if (previewItem) {
      document.body.style.overflow = "hidden";
    }
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [batchDeleteKeys, batchDeleting, busyKey, deleteTarget, previewItem, renameTarget]);

  const breadcrumbs = useMemo(() => {
    const trimmed = currentPrefix.replace(/\/$/, "");
    if (!trimmed) return [] as { label: string; prefix: string }[];
    const parts = trimmed.split("/");
    let acc = "";
    return parts.map((part) => {
      acc += `${part}/`;
      return { label: part, prefix: acc };
    });
  }, [currentPrefix]);

  const keyword = filter.trim().toLowerCase();
  const visiblePrefixes = useMemo(
    () =>
      (data?.prefixes ?? []).filter((item) =>
        item.name.toLowerCase().includes(keyword)
      ),
    [data?.prefixes, keyword]
  );
  const visibleObjects = useMemo(
    () =>
      (data?.objects ?? []).filter((item) =>
        item.name.toLowerCase().includes(keyword)
      ),
    [data?.objects, keyword]
  );

  const handleRefresh = useCallback(() => {
    void loadPrefix(currentPrefix);
  }, [currentPrefix, loadPrefix]);

  useEffect(() => {
    if (!active || !ossConfigured) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "r") {
        event.preventDefault();
        handleRefresh();
      } else if (key === "f") {
        event.preventDefault();
        filterInputRef.current?.focus();
        filterInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, handleRefresh, ossConfigured]);

  const handleGoParent = useCallback(() => {
    void loadPrefix(parentPrefix(currentPrefix));
  }, [currentPrefix, loadPrefix]);

  const handleCopyUrl = useCallback(async (item: OssObjectEntry) => {
    try {
      await copyTextToClipboard(item.url);
      setCopiedKey(item.key);
      setCopyFailedKey(null);
      toast.success("已复制外链");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch (e) {
      console.error("copy url failed", e);
      setCopyFailedKey(item.key);
      toast.error("复制外链失败");
      setTimeout(() => setCopyFailedKey(null), 2000);
    }
  }, [toast]);

  const handleDownload = useCallback(
    async (item: OssObjectEntry) => {
      try {
        const chosenPath = await save({ defaultPath: item.name });
        if (!chosenPath) return;
        setBusyKey(item.key);
        const saved = await downloadFromOss(item.key, item.name, chosenPath);
        toast.success(`已保存到 ${saved}`);
      } catch (e) {
        toast.error(`下载失败: ${e}`);
      } finally {
        setBusyKey(null);
      }
    },
    [toast]
  );

  const handleOpenPreview = useCallback((item: OssObjectEntry) => {
    setPreviewItem(item);
    setPreviewScale(1);
  }, []);

  const handleClosePreview = useCallback(() => {
    setPreviewItem(null);
    setPreviewScale(1);
  }, []);

  const handleRename = useCallback((item: OssObjectEntry) => {
    setRenameTarget(item);
    setRenameValue(item.name);
  }, []);

  const handleConfirmRename = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!renameTarget) return;
      const nextName = renameValue.trim();
      if (!nextName || nextName === renameTarget.name) {
        setRenameTarget(null);
        return;
      }

      const target = renameTarget;
      setBusyKey(target.key);
      setError(null);
      try {
        const result = await renameOssObject(target.key, nextName);
        setData((prev) =>
          prev
            ? {
                ...prev,
                objects: prev.objects.map((obj) =>
                  obj.key === target.key
                    ? {
                        ...obj,
                        key: result.new_key,
                        name: nextName,
                        url: result.url,
                        preview_url: result.preview_url || result.url,
                      }
                    : obj
                ),
              }
            : prev
        );
        setPreviewItem((prev) =>
          prev?.key === target.key
            ? {
                ...prev,
                key: result.new_key,
                name: nextName,
                url: result.url,
                preview_url: result.preview_url || result.url,
              }
            : prev
        );
        setRenameTarget(null);
        toast.success("重命名成功");
      } catch (err) {
        const msg = `重命名失败: ${err}`;
        setError(msg);
        toast.error(msg);
        setRenameTarget(null);
      } finally {
        setBusyKey(null);
      }
    },
    [renameTarget, renameValue, toast]
  );

  const handleDelete = useCallback((item: OssObjectEntry) => {
    setDeleteTarget(item);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyKey(target.key);
    setError(null);
    try {
      await deleteFromOss(target.key);
      setData((prev) =>
        prev
          ? {
              ...prev,
              objects: prev.objects.filter((obj) => obj.key !== target.key),
            }
          : prev
      );
      setSelectedKeys((prev) => {
        if (!prev.has(target.key)) return prev;
        const next = new Set(prev);
        next.delete(target.key);
        return next;
      });
      if (previewItem?.key === target.key) {
        setPreviewItem(null);
        setPreviewScale(1);
      }
      setDeleteTarget(null);
      toast.success("文件已从 OSS 删除");
    } catch (err) {
      const msg = `删除失败: ${err}`;
      setError(msg);
      toast.error(msg);
      setDeleteTarget(null);
    } finally {
      setBusyKey(null);
    }
  }, [deleteTarget, previewItem?.key, toast]);

  const toRef = useCallback(
    (item: OssObjectEntry): OssObjectRef => ({
      objectKey: item.key,
      name: item.name,
      url: item.url,
      previewUrl: item.preview_url || item.url,
    }),
    []
  );

  const selectedObjects = useMemo(
    () => (data?.objects ?? []).filter((obj) => selectedKeys.has(obj.key)),
    [data?.objects, selectedKeys]
  );

  const toggleSelect = useCallback((key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const allVisibleSelected =
    visibleObjects.length > 0 &&
    visibleObjects.every((item) => selectedKeys.has(item.key));

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of visibleObjects) next.delete(item.key);
      } else {
        for (const item of visibleObjects) next.add(item.key);
      }
      return next;
    });
  }, [allVisibleSelected, visibleObjects]);

  const handleConfirmBatchDelete = useCallback(async () => {
    if (!batchDeleteKeys || batchDeleteKeys.length === 0) return;
    setBatchDeleting(true);
    let deletedCount = 0;
    let firstErr: string | null = null;
    const deletedSet = new Set<string>();

    for (const key of batchDeleteKeys) {
      try {
        await deleteFromOss(key);
        deletedSet.add(key);
        deletedCount++;
      } catch (e) {
        if (!firstErr) firstErr = String(e);
      }
    }

    if (deletedSet.size > 0) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              objects: prev.objects.filter((obj) => !deletedSet.has(obj.key)),
            }
          : prev
      );
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const key of deletedSet) next.delete(key);
        return next;
      });
      if (previewItem && deletedSet.has(previewItem.key)) {
        setPreviewItem(null);
        setPreviewScale(1);
      }
    }

    setBatchDeleting(false);
    setBatchDeleteKeys(null);
    if (firstErr) {
      toast.error(`已删除 ${deletedCount} 个，部分失败: ${firstErr}`);
    } else {
      toast.success(`已批量删除 ${deletedCount} 个文件`);
    }
  }, [batchDeleteKeys, previewItem, toast]);

  if (!ossConfigured) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-300 bg-white text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
        <span>请先在设置中配置 OSS 信息</span>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-primary-700"
          >
            <Settings className="h-3.5 w-3.5" />
            前往设置
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700/60 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleGoParent}
            disabled={loading || !currentPrefix}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            上一级
          </button>
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              ref={filterInputRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="筛选当前目录文件 (⌘F)"
              className="w-full rounded-lg border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-sm text-zinc-900 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
        </div>
        {visibleObjects.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5 text-xs dark:border-zinc-800">
            <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="h-3.5 w-3.5 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
              />
              <span>
                {selectedObjects.length > 0
                  ? `已选 ${selectedObjects.length} 项`
                  : `全选当前目录 (${visibleObjects.length})`}
              </span>
            </label>
            {selectedObjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onSendToWatermark(selectedObjects.map(toRef));
                    setSelectedKeys(new Set());
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-primary-700"
                >
                  <Stamp className="h-3.5 w-3.5" />
                  批量加水印
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSendToDecode(selectedObjects.map(toRef));
                    setSelectedKeys(new Set());
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-purple-700"
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  批量解析
                </button>
                <button
                  type="button"
                  onClick={() => setBatchDeleteKeys(selectedObjects.map((o) => o.key))}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-900/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  批量删除
                </button>
              </div>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <button
            onClick={() => void loadPrefix("")}
            className={`rounded-md px-2 py-1 transition ${
              currentPrefix === ""
                ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400"
                : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
            }`}
          >
            根目录
          </button>
          {breadcrumbs.map((crumb) => (
            <div key={crumb.prefix} className="inline-flex items-center gap-1.5">
              <ChevronRight className="h-3 w-3 text-zinc-400" />
              <button
                onClick={() => void loadPrefix(crumb.prefix)}
                className={`rounded-md px-2 py-1 transition ${
                  currentPrefix === crumb.prefix
                    ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400"
                    : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                }`}
              >
                {crumb.label}
              </button>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-700/60 dark:bg-zinc-900">
        {loading && !data ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            正在读取 OSS 文件...
          </div>
        ) : (
          <div className="space-y-2">
            {visiblePrefixes.map((item) => (
              <button
                key={item.prefix}
                onClick={() => void loadPrefix(item.prefix)}
                className="flex w-full items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2.5 text-left transition hover:border-primary-300 hover:bg-primary-50/40 dark:border-zinc-700 dark:hover:border-primary-800 dark:hover:bg-primary-900/10"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-900/20 dark:text-amber-400">
                  <Folder className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    {item.name}
                  </p>
                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                    {item.prefix}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-zinc-400" />
              </button>
            ))}

            {visibleObjects.map((item) => {
              const busy = busyKey === item.key;
              const previewable = isPreviewableImage(item.name);
              const thumbUrl = item.preview_url || item.url;
              return (
                <div
                  key={item.key}
                  className="group flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2.5 transition hover:shadow-sm dark:border-zinc-700/60"
                >
                  <input
                    type="checkbox"
                    checked={selectedKeys.has(item.key)}
                    onChange={() => toggleSelect(item.key)}
                    className="h-3.5 w-3.5 shrink-0 rounded border-zinc-300 text-primary-600 focus:ring-primary-500 dark:border-zinc-600 dark:bg-zinc-800"
                  />
                  {previewable ? (
                    <button
                      type="button"
                      onDoubleClick={() => handleOpenPreview(item)}
                      title="双击预览"
                      className="block shrink-0 cursor-zoom-in rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                    >
                      <RemoteThumb url={thumbUrl} />
                    </button>
                  ) : (
                    <RemoteThumb url={thumbUrl} />
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
                      {item.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span>{formatBytes(item.size)}</span>
                      {item.last_modified && <span>{formatTime(item.last_modified)}</span>}
                      <span className="truncate">{item.key}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-85 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={() => onSendToWatermark([toRef(item)])}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-primary-700 disabled:opacity-40"
                    >
                      <Stamp className="h-3.5 w-3.5" />
                      加水印
                    </button>
                    <button
                      onClick={() => onSendToDecode([toRef(item)])}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-purple-700 disabled:opacity-40"
                    >
                      <ScanSearch className="h-3.5 w-3.5" />
                      解析
                    </button>
                    <button
                      onClick={() => void handleDownload(item)}
                      disabled={busy}
                      title="下载到本地"
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void handleCopyUrl(item)}
                      disabled={busy}
                      title={copyFailedKey === item.key ? "复制失败" : copiedKey === item.key ? "已复制" : "复制外链"}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      {copiedKey === item.key ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => void handleRename(item)}
                      disabled={busy}
                      title="重命名"
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Pencil className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => void handleDelete(item)}
                      disabled={busy}
                      title="删除"
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-500 disabled:opacity-40 dark:hover:bg-red-900/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {data?.is_truncated && data.next_continuation_token && (
              <button
                onClick={() =>
                  void loadPrefix(currentPrefix, data.next_continuation_token ?? undefined, true)
                }
                disabled={loadingMore}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                {loadingMore ? "加载中..." : "加载更多"}
              </button>
            )}

            {!loading && visiblePrefixes.length === 0 && visibleObjects.length === 0 && (
              <div className="flex h-[240px] items-center justify-center text-sm text-zinc-400">
                当前目录暂无文件
              </div>
            )}
          </div>
        )}
      </div>

      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={handleClosePreview}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 text-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{previewItem.name}</p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  滚轮 / 触控板缩放 · Esc 关闭 · {Math.round(previewScale * 100)}%
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewScale((prev) => clampScale(prev - 0.25))}
                  className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                  title="缩小"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewScale(1)}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                  title="重置缩放"
                >
                  {Math.round(previewScale * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewScale((prev) => clampScale(prev + 0.25))}
                  className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                  title="放大"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="ml-1 rounded-lg p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                  title="关闭预览"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              className="min-h-0 flex-1 overflow-auto bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.08),_transparent_55%)]"
              onWheel={(event) => {
                event.preventDefault();
                const delta = Math.max(-0.25, Math.min(0.25, -event.deltaY * 0.002));
                if (delta !== 0) {
                  setPreviewScale((prev) => clampScale(prev + delta));
                }
              }}
            >
              <div className="flex min-h-full min-w-full items-center justify-center p-6">
                <img
                  src={previewItem.preview_url || previewItem.url}
                  alt={previewItem.name}
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: "center center",
                    transition: "transform 120ms ease-out",
                  }}
                  className="max-h-[78vh] max-w-full select-none rounded-xl object-contain shadow-2xl"
                />
              </div>
            </div>
          </div>
        </div>
      )}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => {
            if (busyKey === null) setRenameTarget(null);
          }}
        >
          <form
            onSubmit={(e) => void handleConfirmRename(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              重命名 OSS 文件
            </h2>
            <p className="mt-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
              原文件：{renameTarget.name}
            </p>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              disabled={busyKey !== null}
              autoFocus
              className="mt-3 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                disabled={busyKey !== null}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busyKey !== null || !renameValue.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-primary-700 disabled:opacity-40"
              >
                {busyKey !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                确认重命名
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => {
            if (busyKey === null) setDeleteTarget(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              确认删除 OSS 文件
            </h2>
            <p className="mt-2 break-all text-xs text-zinc-600 dark:text-zinc-300">
              确认删除 OSS 文件 “{deleteTarget.name}” 吗？此操作不可撤销。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={busyKey !== null}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={busyKey !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
              >
                {busyKey !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
      {batchDeleteKeys && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!batchDeleting) setBatchDeleteKeys(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              确认批量删除 OSS 文件
            </h2>
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
              确认删除选中的 {batchDeleteKeys.length} 个 OSS 文件吗？此操作不可撤销。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchDeleteKeys(null)}
                disabled={batchDeleting}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBatchDelete()}
                disabled={batchDeleting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
              >
                {batchDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                确认删除 ({batchDeleteKeys.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
