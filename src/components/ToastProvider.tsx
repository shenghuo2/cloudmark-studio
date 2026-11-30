import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { ToastContext, type ToastType } from "../lib/toastContext";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

let nextToastId = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = "info") => {
      const id = nextToastId++;
      setToasts((prev) => [...prev.slice(-4), { id, message, type }]);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3200);
      timersRef.current.set(id, timer);
    },
    []
  );

  const value = useMemo(
    () => ({
      showToast,
      success: (msg: string) => showToast(msg, "success"),
      error: (msg: string) => showToast(msg, "error"),
      info: (msg: string) => showToast(msg, "info"),
    }),
    [showToast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
        {toasts.map((t) => {
          const palette =
            t.type === "success"
              ? "border-emerald-200 bg-white/95 text-emerald-700 dark:border-emerald-800/60 dark:bg-zinc-900/95 dark:text-emerald-300"
              : t.type === "error"
                ? "border-red-200 bg-white/95 text-red-700 dark:border-red-800/60 dark:bg-zinc-900/95 dark:text-red-300"
                : "border-zinc-200 bg-white/95 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200";
          const icon =
            t.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : t.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-primary-500" />
            );

          return (
            <div
              key={t.id}
              onClick={() => dismiss(t.id)}
              className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-sm transition ${palette}`}
            >
              {icon}
              <span className="min-w-0 flex-1 break-words">{t.message}</span>
              <X className="h-3.5 w-3.5 shrink-0 opacity-50 hover:opacity-100" />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
