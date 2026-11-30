import { useState, useCallback, useEffect } from "react";
import {
  Stamp,
  ScanSearch,
  Wrench,
  Settings,
  Loader2,
  History,
  FolderOpen,
} from "lucide-react";
import WatermarkPage from "./components/WatermarkPage";
import DecodePage from "./components/DecodePage";
import ToolsPage from "./components/ToolsPage";
import SettingsPanel from "./components/SettingsPanel";
import HistoryPage from "./components/HistoryPage";
import OssBrowserPage from "./components/OssBrowserPage";
import { useConfig } from "./hooks/useConfig";
import { useDarkMode } from "./hooks/useDarkMode";
import { openExternalUrl } from "./lib/tauri";
import type { OssObjectRef } from "./lib/tauri";
import appIcon from "./assets/app-icon.svg";

type Page =
  | "watermark"
  | "decode"
  | "ossBrowser"
  | "tools"
  | "history"
  | "settings";

const navItems: { key: Page; label: string; icon: React.ReactNode }[] = [
  {
    key: "watermark",
    label: "添加水印",
    icon: <Stamp className="h-5 w-5" />,
  },
  {
    key: "decode",
    label: "解码水印",
    icon: <ScanSearch className="h-5 w-5" />,
  },
  {
    key: "ossBrowser",
    label: "OSS 文件",
    icon: <FolderOpen className="h-5 w-5" />,
  },
  {
    key: "tools",
    label: "图片工具",
    icon: <Wrench className="h-5 w-5" />,
  },
  {
    key: "history",
    label: "历史记录",
    icon: <History className="h-5 w-5" />,
  },
  {
    key: "settings",
    label: "设置",
    icon: <Settings className="h-5 w-5" />,
  },
];

const GITHUB_URL = "https://github.com/shenghuo2/cloudmark-studio";

function App() {
  const { config, loading, updateOss, updateWatermark, updateCompress, updateDecode } = useConfig();
  const { mode: themeMode, setTheme } = useDarkMode();
  const [page, setPage] = useState<Page>("watermark");
  const [watermarkFiles, setWatermarkFiles] = useState<string[]>([]);
  const [watermarkOssObjects, setWatermarkOssObjects] = useState<OssObjectRef[]>([]);
  const [decodeOssObjects, setDecodeOssObjects] = useState<OssObjectRef[]>([]);

  const handleSendToWatermark = useCallback((paths: string[]) => {
    setWatermarkFiles(paths);
    setPage("watermark");
  }, []);

  const handleSendOssToWatermark = useCallback((items: OssObjectRef[]) => {
    setWatermarkOssObjects(items);
    setPage("watermark");
  }, []);

  const handleSendOssToDecode = useCallback((items: OssObjectRef[]) => {
    setDecodeOssObjects(items);
    setPage("decode");
  }, []);

  const handleOpenSettings = useCallback(() => {
    setPage("settings");
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const idx = Number(event.key) - 1;
      if (Number.isInteger(idx) && idx >= 0 && idx < navItems.length) {
        event.preventDefault();
        setPage(navItems[idx].key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-950">
        <Loader2 className="h-8 w-8 animate-spin text-primary-500" />
      </div>
    );
  }

  const ossConfigured = !!(
    config?.oss?.access_key_id &&
    config?.oss?.access_key_secret &&
    config?.oss?.endpoint &&
    config?.oss?.bucket &&
    config?.oss?.region
  );
  const ossConfigKey = config?.oss
    ? [
        config.oss.endpoint,
        config.oss.bucket,
        config.oss.region,
        config.oss.path_prefix ?? "",
        config.oss.custom_domain ?? "",
      ].join("|")
    : "";
  const appVersion = `v${__APP_VERSION__}`;

  return (
    <div className="flex h-screen bg-zinc-50 dark:bg-zinc-950">
      <aside className="flex w-[200px] shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div
          data-tauri-drag-region
          className="flex h-12 items-center gap-2 border-b border-zinc-100 px-4 dark:border-zinc-800"
        >
          <img
            src={appIcon}
            alt="CloudMark Studio"
            data-tauri-drag-region
            className="h-7 w-7 shrink-0 rounded-lg shadow-xs"
            style={{ imageRendering: "pixelated" }}
          />
          <span
            data-tauri-drag-region
            className="text-sm font-bold text-zinc-800 dark:text-zinc-200"
          >
            CloudMark
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 px-2 py-3">
          {navItems.map((item, idx) => (
            <button
              key={item.key}
              onClick={() => setPage(item.key)}
              title={`${item.label} (⌘${idx + 1} / Ctrl+${idx + 1})`}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                page === item.key
                  ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>
        <div className="px-4 pb-2 pt-1">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => void openExternalUrl(GITHUB_URL)}
              title="在浏览器中打开 GitHub 仓库"
              className="text-center text-xs font-medium text-zinc-500 transition hover:text-primary-600 dark:text-zinc-400 dark:hover:text-primary-400"
            >
              {appVersion}
            </button>
          </div>
        </div>

        <div className="border-t border-zinc-100 px-4 py-3 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <div
              className={`h-2 w-2 rounded-full ${
                ossConfigured
                  ? "bg-emerald-500"
                  : "bg-zinc-300 dark:bg-zinc-600"
              }`}
            />
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {ossConfigured ? "OSS 已连接" : "未配置 OSS"}
            </span>
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-hidden">
        <header
          data-tauri-drag-region
          className="flex h-12 items-center border-b border-zinc-200 px-5 dark:border-zinc-800"
        >
          <h1
            data-tauri-drag-region
            className="text-sm font-semibold text-zinc-700 dark:text-zinc-300"
          >
            {navItems.find((n) => n.key === page)?.label}
          </h1>
        </header>

        <div className="h-[calc(100vh-48px)] overflow-y-auto p-5">
          <div className={page === "watermark" ? "" : "hidden"}>
            <WatermarkPage
              ossConfigured={ossConfigured}
              watermarkConfig={config?.watermark ?? null}
              externalFiles={watermarkFiles}
              externalOssObjects={watermarkOssObjects}
              onOpenSettings={handleOpenSettings}
              active={page === "watermark"}
            />
          </div>
          <div className={page === "decode" ? "" : "hidden"}>
            <DecodePage
              ossConfigured={ossConfigured}
              active={page === "decode"}
              autoDelete={config?.decode?.auto_delete ?? true}
              externalOssObjects={decodeOssObjects}
              onOpenSettings={handleOpenSettings}
            />
          </div>
          <div className={page === "ossBrowser" ? "" : "hidden"}>
            <OssBrowserPage
              ossConfigured={ossConfigured}
              ossConfigKey={ossConfigKey}
              onSendToWatermark={handleSendOssToWatermark}
              onSendToDecode={handleSendOssToDecode}
              onOpenSettings={handleOpenSettings}
              active={page === "ossBrowser"}
            />
          </div>
          <div className={page === "tools" ? "" : "hidden"}>
            <ToolsPage
              autoSave={config?.compress?.auto_save ?? false}
              onSendToWatermark={handleSendToWatermark}
              active={page === "tools"}
            />
          </div>
          <div className={page === "history" ? "" : "hidden"}>
            <HistoryPage />
          </div>
          <div className={page === "settings" ? "" : "hidden"}>
            <SettingsPanel
              ossConfig={config?.oss ?? null}
              onSaveOss={updateOss}
              watermarkConfig={config?.watermark ?? null}
              onSaveWatermark={updateWatermark}
              compressConfig={config?.compress ?? null}
              onSaveCompress={updateCompress}
              decodeConfig={config?.decode ?? null}
              onSaveDecode={updateDecode}
              themeMode={themeMode}
              onSetTheme={setTheme}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
