"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, errMsg } from "./api";
import { ErrorNote } from "./ui";
import { EventPlanner } from "./EventPlanner";
import { LateOrder } from "./LateOrder";
import { MessMenuPanel } from "./MessMenuPanel";
import { RulebookDrawer, type TraceItem } from "./RulebookDrawer";
import type { RulebookResult } from "@/lib/rulebook/index";

type Mode = { app: string; mcp: "mock" | "live"; ocr: "mock" | "live"; demoLogin: boolean };
export interface Me { label: string; role: "member" | "treasurer" | "approver"; hostelBlockId: string }
interface SessionResp { authenticated: boolean; user: Me | null; mode: Mode; personas: { id: string; label: string; role: string }[] }

const Ctx = createContext<{ me: Me; mode: Mode; trace: (label: string, r: RulebookResult) => void }>(null as never);
export const useApp = () => useContext(Ctx);

const TABS = [{ id: "event", label: "Society event" }, { id: "late", label: "Late order" }, { id: "mess", label: "Mess menu" }] as const;

export function AppShell() {
  const [s, setS] = useState<SessionResp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("event");
  const [open, setOpen] = useState(false);
  const [traces, setTraces] = useState<TraceItem[]>([]);

  const load = useCallback(async () => { try { setS(await api<SessionResp>("/api/session")); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { void load(); }, [load]);

  const signIn = async (personaId: string) => {
    setErr(null);
    try { if (s?.authenticated) await api("/api/session", { method: "DELETE" }); await api("/api/session", { json: { personaId } }); setTraces([]); await load(); }
    catch (e) { setErr(errMsg(e)); }
  };
  const signOut = async () => { await api("/api/session", { method: "DELETE" }).catch(() => undefined); setTraces([]); await load(); };
  const trace = useCallback((label: string, r: RulebookResult) => setTraces((t) => [{ label, at: new Date().toLocaleTimeString(), r }, ...t].slice(0, 12)), []);

  if (!s) return <main className="p-8 text-center text-sm text-slate2-500">{err ?? "Loading…"}</main>;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 py-2">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-swiggy font-display text-lg font-black text-white">P</span>
          <h1 className="font-display text-lg font-extrabold leading-tight">PlateB</h1>
        </div>
        {s.user && (
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-white px-3 py-1 text-xs font-medium ring-1 ring-slate2-200">{s.user.label}</span>
            <button className="btn-ghost" onClick={() => setOpen(true)}>Rulebook trace</button>
            <button className="btn-ghost" onClick={signOut}>Sign out</button>
          </div>
        )}
      </header>

      <div role="note" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-swiggy-soft px-3 py-2 text-xs text-slate2-900">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${s.mode.mcp === "live" ? "bg-[#E6F5EC] text-[#14663A]" : "bg-white text-slate2-700 ring-1 ring-slate2-200"}`}>Swiggy MCP: {s.mode.mcp === "live" ? "live reads" : "simulated fixtures"}</span>
        <span className={`rounded-full px-2 py-0.5 font-semibold ${s.mode.ocr === "live" ? "bg-[#E6F5EC] text-[#14663A]" : "bg-white text-slate2-700 ring-1 ring-slate2-200"}`}>Menu reading: {s.mode.ocr === "live" ? "vision model" : "sample"}</span>
        <span>Society Desk approvals, the wallet, receipts and refunds are simulated proposals. No real order is ever placed.</span>
      </div>

      <ErrorNote message={err} />

      {!s.authenticated || !s.user ? (
        <section className="mx-auto mt-10 max-w-xl text-center">
          <h2 className="font-display text-2xl font-extrabold">Every campus order, checked before you pay</h2>
          <p className="mt-2 text-sm text-slate2-700">One rulebook asks three questions: is it approved, will it reach the gate before the cutoff, and does it fit the budget?</p>
          {s.mode.demoLogin ? (
            <div className="mt-6 grid gap-3 text-left sm:grid-cols-3">
              {s.personas.map((p) => (
                <button key={p.id} onClick={() => signIn(p.id)} className="card p-4 text-left transition hover:border-swiggy">
                  <span className="text-xs font-semibold text-swiggy-dark">{p.role}</span>
                  <span className="mt-1 block font-semibold">{p.label}</span>
                </button>
              ))}
            </div>
          ) : <p className="mt-6 rounded-xl bg-white p-4 text-sm ring-1 ring-slate2-200">Sign-in is switched off on this deployment.</p>}
          <p className="mt-4 text-xs text-slate2-500">Demo sign-in: pick a role to try the flow. Real college sign-in isn't built yet.</p>
        </section>
      ) : (
        <Ctx.Provider value={{ me: s.user, mode: s.mode, trace }}>
          <nav className="mt-5 flex gap-1 rounded-xl bg-slate2-100 p-1" aria-label="Sections">
            {TABS.map((t) => <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === t.id ? "bg-white shadow-sm" : "text-slate2-700 hover:bg-white/60"}`}>{t.label}</button>)}
          </nav>
          <div className="mt-5">{tab === "event" ? <EventPlanner /> : tab === "late" ? <LateOrder /> : <MessMenuPanel />}</div>
          <p className="mt-8 text-center text-xs text-slate2-500">Switch role to try the approval flow:{" "}
            {s.personas.map((p) => <button key={p.id} className="mx-1 underline decoration-slate2-200 underline-offset-2 hover:text-swiggy-dark" onClick={() => signIn(p.id)}>{p.role}</button>)}
          </p>
          <RulebookDrawer open={open} onClose={() => setOpen(false)} traces={traces} />
        </Ctx.Provider>
      )}
    </div>
  );
}
