import type { CheckResult } from "@/lib/types";

export interface ApiErrorBody { code: string; message: string; result?: CheckResult }
export class ApiFailure extends Error {
  constructor(public status: number, public error: ApiErrorBody, public traceId?: string) { super(error.message); }
}

/** Same-origin fetch wrapper. The browser never sends prices, roles or secrets; the server decides all of those. */
export async function api<T>(path: string, opts: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? (opts.json || opts.form ? "POST" : "GET"), credentials: "same-origin", headers: {} };
  if (opts.json !== undefined) { (init.headers as Record<string, string>)["content-type"] = "application/json"; init.body = JSON.stringify(opts.json); }
  if (opts.form) init.body = opts.form;
  let res: Response;
  try { res = await fetch(path, init); } catch { throw new ApiFailure(0, { code: "offline", message: "Can't reach the server. Check your connection." }); }
  let data: any = null;
  try { data = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) throw new ApiFailure(res.status, data?.error ?? { code: "http_" + res.status, message: "The request failed." }, data?.traceId);
  return data as T;
}

export const errMsg = (e: unknown) => (e instanceof ApiFailure ? e.error.message : "Something went wrong.");

/** Today's date in campus time (IST) combined with an HH:MM the person typed, as an ISO string with offset. */
export function istIso(hhmm: string, now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return `${ist.toISOString().slice(0, 10)}T${hhmm}:00+05:30`;
}
