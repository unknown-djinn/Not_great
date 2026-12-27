"use client";
import { useEffect, useState } from "react";
import type { RulebookResult } from "@/lib/rulebook/index";
import { api } from "./api";
import { StatusBadge } from "./ui";

export interface TraceItem { label: string; at: string; r: RulebookResult }
interface Entry { id: string; ts: string; traceId: string; scope: string; level: string; code: string; message: string }

export function RulebookDrawer({ open, onClose, traces }: { open: boolean; onClose: () => void; traces: TraceItem[] }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    if (!open) return;
    api<{ entries: Entry[] }>("/api/diagnostics").then((r) => setEntries(r.entries)).catch(() => setEntries([]));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate2-900/30" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Rulebook trace and errors" className="h-full w-full max-w-md overflow-y-auto bg-[#faf7f2] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="font-display text-lg font-bold">Rulebook trace</h2><button className="btn-ghost" onClick={onClose}>Close</button></div>
        <h3 className="mt-4 text-sm font-semibold">Recent checks</h3>
        <ul className="mt-2 space-y-2">
          {traces.length === 0 && <li className="text-sm text-slate2-500">Nothing checked yet.</li>}
          {traces.map((t, i) => (
            <li key={i} className="card p-3 text-sm">
              <div className="flex items-center justify-between"><span className="font-medium">{t.label}</span><StatusBadge status={t.r.overall} /></div>
              <p className="text-xs text-slate2-500">{t.at} · trace {t.r.traceId.slice(0, 8)}</p>
              <ul className="mt-1 space-y-0.5 text-xs">{t.r.checks.map((c) => <li key={c.check}><b className="capitalize">{c.check}:</b> {c.reason}</li>)}</ul>
            </li>
          ))}
        </ul>
        <h3 className="mt-5 text-sm font-semibold">Errors and rejections (your session only)</h3>
        <ul className="mt-2 space-y-2">
          {entries.length === 0 && <li className="text-sm text-slate2-500">None.</li>}
          {entries.map((e) => <li key={e.id} className="card p-3 text-xs"><b>{e.scope}</b> · {e.code}<p className="mt-0.5 text-slate2-700">{e.message}</p><p className="mt-0.5 text-slate2-500">{new Date(e.ts).toLocaleTimeString()} · trace {e.traceId.slice(0, 8)}</p></li>)}
        </ul>
      </aside>
    </div>
  );
}
