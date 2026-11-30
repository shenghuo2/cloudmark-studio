export interface HistoryRecord {
  id: string;
  type: "watermark" | "decode";
  name: string;
  url: string;
  watermarkText?: string;
  decodedText?: string;
  objectKey?: string;
  timestamp: number;
}

export const HISTORY_UPDATED_EVENT = "history-updated";
const STORAGE_KEY = "cloudmark-history";

export function loadHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as HistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: HistoryRecord[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/** Add a record to history (called from other pages). */
export function pushHistory(record: Omit<HistoryRecord, "id" | "timestamp">) {
  const records = loadHistory();
  const entry: HistoryRecord = {
    ...record,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
  };
  records.unshift(entry);
  if (records.length > 200) records.length = 200;
  saveHistory(records);
  window.dispatchEvent(new CustomEvent(HISTORY_UPDATED_EVENT));
}
