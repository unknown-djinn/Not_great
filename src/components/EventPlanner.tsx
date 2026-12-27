"use client";
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/money";
import type { StoredEvent } from "@/lib/store";
import { CAMPUS } from "@/lib/campus";
import { api, errMsg, istIso } from "./api";
import { useApp } from "./AppShell";
import { CheckCard, ErrorNote, GateTimeline, StatusBadge } from "./ui";

interface ListResp { society: { name: string; walletPaise: number; autoApproveBelowPaise: number }; events: StoredEvent[] }
const STATUS_LABEL: Record<string, string> = { draft: "Draft", pending_approval: "Waiting for approver", changes_requested: "Changes requested", approved: "Approved", rejected: "Rejected" };

export function EventPlanner() {
  const { me, mode, trace } = useApp();
  const [list, setList] = useState<ListResp | null>(null);
  const [sel, setSel] = useState<StoredEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [f, setF] = useState({ name: "Friday photography workshop", headcount: 60, veg: 40, nonVeg: 15, jain: 5, total: 6000, perHead: 100, target: "18:15", now: "17:30", block: me.hostelBlockId });

  const refresh = useCallback(async () => { try { const r = await api<ListResp>("/api/events"); setList(r); setSel((s) => (s ? r.events.find((e) => e.id === s.id) ?? s : s)); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async <T,>(fn: () => Promise<T>) => { setBusy(true); setErr(null); setNote(null); try { return await fn(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };

  const create = () => run(async () => {
    const r = await api<{ event: StoredEvent }>("/api/events", { json: { name: f.name, headcount: f.headcount, dietMix: { veg: f.veg, nonVeg: f.nonVeg, jain: f.jain }, totalCapRupees: f.total, perHeadCapRupees: f.perHead, targetArrivalIso: istIso(f.target), hostelBlockId: f.block, ...(mode.app === "demo" ? { nowIso: istIso(f.now) } : {}) } });
    setSel(r.event); trace(`Plan: ${r.event.name}`, r.event.rulebook); await refresh();
  });
  const act = (action: string, extra: Record<string, unknown> = {}) => run(async () => {
    if (!sel) return;
    const r = await api<{ event: StoredEvent; note?: string }>(`/api/events/${sel.id}`, { json: { action, ...extra } });
    setSel(r.event); setNote(r.note ?? null); setComment(""); trace(`${action}: ${r.event.name}`, r.event.rulebook); await refresh();
  });

  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  const txt = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const canPropose = me.role !== "approver";
  const time = sel?.rulebook.checks.find((c) => c.check === "time");

  return (
    <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
      <div className="space-y-5">
        <section className="card p-4">
          <h2 className="font-display text-lg font-bold">Plan an event order</h2>
          <p className="text-xs text-slate2-500">Demo story 1: society basket, approval, gate cutoff, receipt pack.</p>
          {!canPropose && <p className="mt-3 rounded-lg bg-swiggy-soft px-3 py-2 text-sm">Approvers can't propose orders they'd approve. Pick a request from the list to review it, or switch to member.</p>}
          <fieldset disabled={!canPropose || busy} className="mt-3 space-y-3">
            <div><label className="label" htmlFor="ev-name">Event name</label><input id="ev-name" className="field" value={f.name} maxLength={80} onChange={txt("name")} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="ev-head">Headcount</label><input id="ev-head" type="number" min={1} max={2000} className="field" value={f.headcount} onChange={num("headcount")} /></div>
              <div><label className="label" htmlFor="ev-block">Hostel block</label><select id="ev-block" className="field" value={f.block} onChange={txt("block")}>{CAMPUS.hostelBlocks.map((b) => <option key={b.id} value={b.id}>{b.name} (cutoff {b.cutoff})</option>)}</select></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><label className="label" htmlFor="ev-veg">Veg</label><input id="ev-veg" type="number" min={0} className="field" value={f.veg} onChange={num("veg")} /></div>
              <div><label className="label" htmlFor="ev-nv">Non-veg</label><input id="ev-nv" type="number" min={0} className="field" value={f.nonVeg} onChange={num("nonVeg")} /></div>
              <div><label className="label" htmlFor="ev-jn">Jain</label><input id="ev-jn" type="number" min={0} className="field" value={f.jain} onChange={num("jain")} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="ev-total">Total cap (₹)</label><input id="ev-total" type="number" min={1} className="field" value={f.total} onChange={num("total")} /></div>
              <div><label className="label" htmlFor="ev-ph">Per-head cap (₹)</label><input id="ev-ph" type="number" min={1} className="field" value={f.perHead} onChange={num("perHead")} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="ev-target">Food at gate by</label><input id="ev-target" type="time" className="field" value={f.target} onChange={txt("target")} /></div>
              {mode.app === "demo" && <div><label className="label" htmlFor="ev-now">Pretend it's now</label><input id="ev-now" type="time" className="field" value={f.now} onChange={txt("now")} /></div>}
            </div>
            <button type="button" className="btn-primary w-full" onClick={create}>{busy ? "Planning…" : "Plan basket and run the rulebook"}</button>
          </fieldset>
        </section>

        <section className="card p-4">
          <div className="flex items-center justify-between"><h3 className="font-display font-bold">Society events</h3><button className="text-xs font-semibold text-swiggy-dark" onClick={refresh}>Refresh</button></div>
          {list && <p className="mt-1 text-xs text-slate2-500">{list.society.name} wallet (simulated): {formatINR(list.society.walletPaise)}. Auto-approve below {formatINR(list.society.autoApproveBelowPaise)}.</p>}
          <ul className="mt-3 space-y-2">
            {list?.events.length === 0 && <li className="text-sm text-slate2-500">No events yet.</li>}
            {list?.events.map((e) => (
              <li key={e.id}><button onClick={() => { setSel(e); setErr(null); setNote(null); }} className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${sel?.id === e.id ? "border-swiggy bg-swiggy-soft" : "border-slate2-200 hover:bg-slate2-50"}`}>
                <span className="block font-medium">{e.name}</span><span className="text-xs text-slate2-500">{STATUS_LABEL[e.status]} · {formatINR(e.totalPaise)} · {e.createdBy.label.split(",")[0]}</span>
              </button></li>
            ))}
          </ul>
        </section>
      </div>

      <div className="space-y-4">
        <ErrorNote message={err} />
        {note && <p className="rounded-lg bg-[#E6F5EC] px-3 py-2 text-sm text-[#14663A]">{note}</p>}
        {!sel ? <div className="card grid min-h-[260px] place-items-center p-8 text-center text-sm text-slate2-500">Plan an event to see its basket and the three checks here.</div> : (
          <>
            <section className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="font-display text-xl font-bold">{sel.name}</h2><p className="text-xs text-slate2-500">{sel.brief.headcount} people · {CAMPUS.hostelBlocks.find((b) => b.id === sel.brief.hostelBlockId)?.name} · {STATUS_LABEL[sel.status]}</p></div>
                <StatusBadge status={sel.rulebook.overall} />
              </div>
              {time && <div className="mt-4"><GateTimeline time={time} /></div>}
              <table className="mt-4 w-full text-sm">
                <thead className="text-left text-xs text-slate2-500"><tr><th className="pb-1 font-medium">Item</th><th className="pb-1 text-right font-medium">Qty</th><th className="pb-1 text-right font-medium">Amount</th></tr></thead>
                <tbody>{sel.lines.map((l) => <tr key={l.lineId} className="border-t border-slate2-100"><td className="py-1.5">{l.name}<span className="ml-2 text-xs text-slate2-500">{l.diet}</span></td><td className="py-1.5 text-right">{l.qty}</td><td className="py-1.5 text-right">{formatINR(l.unitPaise * l.qty)}</td></tr>)}</tbody>
                <tfoot className="text-slate2-700">
                  <tr className="border-t border-slate2-200"><td colSpan={2} className="py-1">Taxes</td><td className="py-1 text-right">{formatINR(sel.fees.taxesPaise)}</td></tr>
                  <tr><td colSpan={2} className="py-1">Packaging</td><td className="py-1 text-right">{formatINR(sel.fees.packagingPaise)}</td></tr>
                  <tr><td colSpan={2} className="py-1">Delivery and platform</td><td className="py-1 text-right">{formatINR(sel.fees.deliveryPaise + sel.fees.platformPaise)}</td></tr>
                  <tr className="border-t border-slate2-200 font-bold text-slate2-900"><td colSpan={2} className="py-1.5">True final price</td><td className="py-1.5 text-right">{formatINR(sel.totalPaise)}</td></tr>
                </tfoot>
              </table>
              {sel.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-slate2-700">{sel.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            </section>

            <div className="grid gap-3 md:grid-cols-3">{sel.rulebook.checks.map((c) => <CheckCard key={c.check} check={c} />)}</div>

            <section className="card space-y-3 p-4">
              <h3 className="font-display font-bold">Next step</h3>
              {(sel.status === "draft" || sel.status === "changes_requested") && me.role !== "approver" && <button className="btn-primary" disabled={busy} onClick={() => act("submit")}>Send for approval</button>}
              {sel.status === "pending_approval" && me.role === "approver" && (
                <div className="space-y-2">
                  <label className="label" htmlFor="cmt">Comment (needed to request changes or reject)</label>
                  <input id="cmt" className="field" maxLength={280} value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-primary" disabled={busy} onClick={() => act("approve", comment ? { comment } : {})}>Approve</button>
                    <button className="btn-ghost" disabled={busy} onClick={() => act("request_changes", { comment })}>Request changes</button>
                    <button className="btn-ghost" disabled={busy} onClick={() => act("reject", { comment })}>Reject</button>
                  </div>
                </div>
              )}
              {sel.status === "pending_approval" && me.role !== "approver" && <p className="text-sm text-slate2-700">Waiting for the approver. Switch to the approver role below to sign off.</p>}
              {sel.status === "approved" && !sel.receipt && (me.role === "treasurer" ? <button className="btn-primary" disabled={busy} onClick={() => act("pay")}>Pay from society wallet (simulated)</button> : <p className="text-sm text-slate2-700">Approved. The treasurer pays from the society wallet.</p>)}
              {sel.status === "rejected" && <p className="text-sm text-slate2-700">Rejected. Plan a new order.</p>}
              {sel.history.length > 0 && <ol className="space-y-1 border-t border-slate2-100 pt-3 text-xs text-slate2-700">{sel.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleTimeString()} · {h.actorRole} {h.action.replace("_", " ")} → {STATUS_LABEL[h.to]}{h.comment ? ` — “${h.comment}”` : ""}</li>)}</ol>}
            </section>

            {sel.receipt && (
              <section className="card border-swiggy p-4">
                <div className="flex items-center justify-between"><h3 className="font-display font-bold">Receipt pack</h3><span className="rounded bg-swiggy-soft px-2 py-0.5 text-xs font-semibold text-swiggy-dark">Simulated</span></div>
                <p className="mt-1 text-sm">{sel.receipt.eventName}: {formatINR(sel.receipt.totalPaise)} total, about {formatINR(sel.receipt.perHeadPaise)} per head for {sel.receipt.headcount} people. Paid from: {sel.receipt.paidFrom}.</p>
                <ul className="mt-2 list-disc pl-5 text-xs text-slate2-700">{sel.receipt.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
