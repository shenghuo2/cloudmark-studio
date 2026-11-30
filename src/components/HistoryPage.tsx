import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Trash2,
  Copy,
  Link,
  Check,
  Clock,
  Stamp,
  ScanSearch,
  Search,
} from "lucide-react";
import { copyImageToClipboard, copyTextToClipboard } from "../lib/tauri";
import {
  HISTORY_UPDATED_EVENT,
  loadHistory,
  saveHistory,
  type HistoryRecord,
} from "../lib/history";
import { useToast } from "../lib/toastContext";

function IconBtn({
  onClick,
  title,
  className,
  children,
}: {
  onClick: () => void;
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`rounded-lg p-1.5 transition ${className ?? "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-700 dark:hover:text-zinc-300"}`}
    >
      {children}
    </button>
  );
}

export default function HistoryPage() {
  const [records, setRecords] = useState<HistoryRecord[]>(loadHistory);
  const [filterType, setFilterType] = useState<"all" | "watermark" | "decode">("all");
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  // Listen for updates from other pages
  useEffect(() => {
    const handler = () => setRecords(loadHistory());
    window.addEventListener(HISTORY_UPDATED_EVENT, handler);
    return () => window.removeEventListener(HISTORY_UPDATED_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!confirmClear) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmClear(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmClear]);

  const handleDelete = useCallback((id: string) => {
    setRecords((prev) => {
      const next = prev.filter((r) => r.id !== id);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleConfirmClear = useCallback(() => {
    saveHistory([]);
    setRecords([]);
    setConfirmClear(false);
  }, []);

  const visibleRecords = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return records.filter((rec) => {
      if (filterType !== "all" && rec.type !== filterType) return false;
      if (!kw) return true;
      return (
        rec.name.toLowerCase().includes(kw) ||
        (rec.watermarkText ?? "").toLowerCase().includes(kw) ||
        (rec.decodedText ?? "").toLowerCase().includes(kw) ||
        (rec.objectKey ?? "").toLowerCase().includes(kw)
      );
    });
  }, [filterType, query, records]);

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700/60 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-800">
            {([
              { key: "all", label: "全部" },
              { key: "watermark", label: "加水印" },
              { key: "decode", label: "解码" },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterType(tab.key)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  filterType === tab.key
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            共 {visibleRecords.length} 条
          </span>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2">
          <div className="relative min-w-[180px] max-w-xs flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件名或水印文本"
              className="w-full rounded-lg border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
          {records.length > 0 && (
            <button
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-red-500 transition hover:bg-red-50 dark:hover:bg-red-900/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空历史
            </button>
          )}
        </div>
      </div>

      {/* List */}
      {visibleRecords.length > 0 ? (
        <div className="flex-1 space-y-1.5 overflow-y-auto">
          {visibleRecords.map((rec) => (
            <HistoryItem
              key={rec.id}
              record={rec}
              onDelete={handleDelete}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">
          {records.length === 0 ? "暂无历史记录" : "没有匹配的记录"}
        </div>
      )}

      {confirmClear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setConfirmClear(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              确认清空历史记录
            </h2>
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
              将清空本地保存的 {records.length} 条历史记录（不会删除 OSS 上的文件），确定继续吗？
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmClear}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
              >
                确认清空
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function HistoryItem({
  record,
  onDelete,
}: {
  record: HistoryRecord;
  onDelete: (id: string) => void;
}) {
  const toast = useToast();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [copyImgFailed, setCopyImgFailed] = useState(false);

  async function handleCopyUrl() {
    try {
      await copyTextToClipboard(record.url);
      setCopiedUrl(true);
      toast.success("已复制外链");
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch (error) {
      console.error("copy url failed", error);
      toast.error("复制外链失败");
    }
  }

  async function handleCopyImage() {
    try {
      await copyImageToClipboard(record.url);
      setCopiedImg(true);
      setCopyImgFailed(false);
      toast.success("图片已复制到剪贴板");
      setTimeout(() => setCopiedImg(false), 2000);
    } catch (error) {
      console.error("copy image failed", error);
      setCopyImgFailed(true);
      toast.error(`复制图片失败: ${error}`);
      setTimeout(() => setCopyImgFailed(false), 2000);
    }
  }

  async function handleCopyDecodedText() {
    if (!record.decodedText) return;
    try {
      await copyTextToClipboard(record.decodedText);
      setCopiedText(true);
      toast.success("已复制解码水印文本");
      setTimeout(() => setCopiedText(false), 2000);
    } catch (error) {
      toast.error(`复制失败: ${error}`);
    }
  }

  const time = new Date(record.timestamp);
  const timeStr = `${time.getMonth() + 1}/${time.getDate()} ${time.getHours().toString().padStart(2, "0")}:${time.getMinutes().toString().padStart(2, "0")}`;

  const isWatermark = record.type === "watermark";

  return (
    <div className="group flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 transition hover:shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900">
      {/* Icon */}
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
          isWatermark
            ? "bg-primary-50 text-primary-500 dark:bg-primary-900/20"
            : "bg-purple-50 text-purple-500 dark:bg-purple-900/20"
        }`}
      >
        {isWatermark ? <Stamp className="h-5 w-5" /> : <ScanSearch className="h-5 w-5" />}
      </div>

      {/* Info */}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
          {record.name}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              isWatermark
                ? "text-primary-600 bg-primary-50 dark:bg-primary-900/30"
                : "text-purple-600 bg-purple-50 dark:bg-purple-900/30"
            }`}
          >
            {isWatermark ? "加水印" : "解码"}
          </span>
          {record.watermarkText && (
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              水印: {record.watermarkText}
            </span>
          )}
          {record.decodedText && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
              {record.decodedText}
              <button
                type="button"
                onClick={() => void handleCopyDecodedText()}
                title="复制水印文本"
                className="rounded p-0.5 text-emerald-600 transition hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-800/50"
              >
                {copiedText ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </button>
            </span>
          )}
          <span className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400">
            <Clock className="h-3 w-3" />
            {timeStr}
          </span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-0.5 opacity-85 group-hover:opacity-100 transition-opacity">
        {record.url && (
          <>
            <IconBtn onClick={handleCopyImage} title={copyImgFailed ? "复制失败" : copiedImg ? "已复制" : "复制图片到剪切板"}>
              {copiedImg ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            </IconBtn>
            <IconBtn onClick={handleCopyUrl} title={copiedUrl ? "已复制" : "复制外链"}>
              {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Link className="h-3.5 w-3.5" />}
            </IconBtn>
          </>
        )}
        <IconBtn
          onClick={() => onDelete(record.id)}
          title="删除记录"
          className="text-zinc-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </IconBtn>
      </div>
    </div>
  );
}
