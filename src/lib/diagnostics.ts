import "server-only";

export interface LogEntry { id: string; ts: string; traceId: string; sessionId?: string; scope: string; level: "info" | "warn" | "error"; code: string; message: string; meta?: Record<string, unknown> }

const SENSITIVE = /(image|buffer|bytes|token|secret|authorization|cookie|password|dataurl|base64|apikey|api_key|rawtext|menutext)/i;
const MAX = 200;
type G = typeof globalThis & { __mmLog?: LogEntry[] };
const store = (): LogEntry[] => ((globalThis as G).__mmLog ??= []);

/** Remove anything that could hold raw images, secrets or long free text before it is logged or shown. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (typeof value === "string") {
    if (/^data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(value)) return "[redacted-data-url]";
    return value.length > 160 ? `${value.slice(0, 40)}…[${value.length} chars redacted]` : value;
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    if (value instanceof Uint8Array || value instanceof ArrayBuffer) return "[redacted-binary]";
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? "[redacted]" : redact(v, depth + 1)]));
  }
  return value;
}

export function logEvent(e: Omit<LogEntry, "id" | "ts" | "meta"> & { meta?: unknown }): LogEntry {
  const entry: LogEntry = { id: crypto.randomUUID(), ts: new Date().toISOString(), traceId: e.traceId, ...(e.sessionId ? { sessionId: e.sessionId } : {}), scope: e.scope, level: e.level, code: e.code, message: e.message.slice(0, 300), ...(e.meta !== undefined ? { meta: redact(e.meta) as Record<string, unknown> } : {}) };
  const s = store();
  s.push(entry);
  if (s.length > MAX) s.splice(0, s.length - MAX);
  if (e.level === "error") console.error(`[${entry.traceId}] ${entry.scope}/${entry.code}: ${entry.message}`);
  return entry;
}

/** A person only ever sees the entries that belong to their own session. */
export const entriesForSession = (sessionId: string, limit = 50): LogEntry[] => store().filter((x) => x.sessionId === sessionId).slice(-limit).reverse();
export const __clearLogForTests = () => { store().length = 0; };
