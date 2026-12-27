"use client";
import { useRef, useState } from "react";
import { formatINR } from "@/lib/money";
import type { MessMenu } from "@/lib/mess/schema";
import { DAYS, LOW_CONFIDENCE, SLOTS } from "@/lib/mess/schema";
import type { MessPlan, PlanSlot } from "@/lib/mess/plan";
import { api, errMsg } from "./api";
import { ErrorNote, StatusBadge } from "./ui";

const MAX_MB = 5;
const STATUS_TEXT: Record<PlanSlot["status"], string> = { mess_covered: "Mess covers it", swiggy_suggested: "Swiggy fills the gap", needs_review: "Needs a look", over_budget: "Over budget", no_option: "No option found" };

export function MessMenuPanel() {
  const [menu, setMenu] = useState<MessMenu | null>(null);
  const [saved, setSaved] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [diet, setDiet] = useState<"veg" | "non-veg" | "jain">("veg");
  const [budget, setBudget] = useState(600);
  const [protein, setProtein] = useState(true);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<{ plan: MessPlan; source: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const guard = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };

  const upload = (file: File | undefined) => file && guard(async () => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Only JPEG, PNG or WebP photos.");
    if (file.size > MAX_MB * 1048576) throw new Error(`That photo is over ${MAX_MB} MB.`);
    const fd = new FormData(); fd.append("photo", file);
    const r = await api<{ menu: MessMenu; note?: string }>("/api/mess-menu/digitise", { form: fd });
    setMenu(r.menu); setSaved(false); setPlan(null); setNote(r.note ?? null);
  }).catch(() => undefined).then(() => { if (fileRef.current) fileRef.current.value = ""; });

  const fromText = () => guard(async () => { const r = await api<{ menu: MessMenu }>("/api/mess-menu/digitise", { json: { text } }); setMenu(r.menu); setSaved(false); setPlan(null); setNote(null); });
  const save = () => menu && guard(async () => { const r = await api<{ menu: MessMenu }>("/api/mess-menu", { method: "PUT", json: { menu } }); setMenu(r.menu); setSaved(true); });
  const wipe = () => guard(async () => { await api("/api/mess-menu", { method: "DELETE" }); setMenu(null); setPlan(null); setSaved(false); setNote(null); });
  const build = () => guard(async () => {
    const pick = (s: Set<string>) => [...s].map((k) => { const [day, slot] = k.split("|"); return { day, slot }; });
    const r = await api<any>("/api/mess-menu/plan", { json: { diet, weeklyBudgetRupees: budget, skipped: pick(skip), closed: [], wantProtein: protein } });
    if (r.ok) setPlan({ plan: r.plan, source: r.source }); else { setPlan(null); setErr(r.reason); }
  });

  const edit = (i: number, dishName: string) => menu && setMenu({ ...menu, cells: menu.cells.map((c, j) => (j === i ? { ...c, dishName, confidenceScore: 1 } : c)) });
  const remove = (i: number) => menu && setMenu({ ...menu, cells: menu.cells.filter((_, j) => j !== i) });
  const lowCount = menu?.cells.filter((c) => c.confidenceScore < LOW_CONFIDENCE).length ?? 0;
  const toggle = (k: string) => { const n = new Set(skip); n.has(k) ? n.delete(k) : n.add(k); setSkip(n); };

  return (
    <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
      <div className="space-y-5">
        <section className="card space-y-3 p-4">
          <h2 className="font-display text-lg font-bold">Add your mess menu</h2>
          <p className="text-xs text-slate2-500">Photos are checked, stripped of location and camera data, read once and not stored. Only the text you confirm is kept, and you can delete it any time.</p>
          <div><label className="label" htmlFor="mm-file">Photo of the menu (JPEG, PNG, WebP, up to {MAX_MB} MB)</label>
            <input id="mm-file" ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="field" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></div>
          <div><label className="label" htmlFor="mm-text">Or paste it as text, one line per meal</label>
            <textarea id="mm-text" className="field h-28 font-mono text-xs" maxLength={20000} placeholder={"Mon | Lunch | Dal Tadka, Jeera Rice\nMon | Dinner | Aloo Gobi, Chapati"} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn-ghost mt-2 w-full" disabled={busy || text.trim().length < 3} onClick={fromText}>Read pasted text</button></div>
          {menu && <button className="text-xs font-semibold text-[#A3281C] underline" onClick={wipe}>Delete my mess menu data</button>}
        </section>

        {menu && (
          <section className="card space-y-3 p-4">
            <h3 className="font-display font-bold">Plan preferences</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="mm-diet">Diet</label><select id="mm-diet" className="field" value={diet} onChange={(e) => setDiet(e.target.value as typeof diet)}><option value="veg">Veg</option><option value="non-veg">Non-veg</option><option value="jain">Jain</option></select></div>
              <div><label className="label" htmlFor="mm-bud">Week budget (₹)</label><input id="mm-bud" type="number" min={0} className="field" value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={protein} onChange={(e) => setProtein(e.target.checked)} />Add protein when a mess meal has little</label>
            <fieldset><legend className="label">Meals I'll skip</legend>
              <div className="overflow-x-auto"><table className="w-full text-center text-xs"><thead><tr><th /> {SLOTS.map((s) => <th key={s} className="px-1 font-medium capitalize text-slate2-500">{s.slice(0, 5)}</th>)}</tr></thead>
                <tbody>{DAYS.map((d) => <tr key={d}><th className="pr-2 text-left font-medium">{d}</th>{SLOTS.map((s) => <td key={s}><input type="checkbox" aria-label={`Skip ${d} ${s}`} checked={skip.has(`${d}|${s}`)} onChange={() => toggle(`${d}|${s}`)} /></td>)}</tr>)}</tbody></table></div>
            </fieldset>
            <button className="btn-primary w-full" disabled={busy || !saved} onClick={build}>{saved ? "Build my plan" : "Save the menu first"}</button>
          </section>
        )}
      </div>

      <div className="space-y-4">
        <ErrorNote message={err} />
        {note && <p className="rounded-lg bg-swiggy-soft px-3 py-2 text-sm">{note}</p>}
        {!menu ? <div className="card grid min-h-[260px] place-items-center p-8 text-center text-sm text-slate2-500">Upload a photo or paste your mess menu. You'll check it here before anything is planned.</div> : (
          <section className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-display text-lg font-bold">Check what was read</h3><p className="text-xs text-slate2-500">{menu.cells.length} dishes{lowCount > 0 ? ` · ${lowCount} hard to read, highlighted` : ""}</p></div>
              <button className="btn-primary" disabled={busy || menu.cells.length === 0} onClick={save}>{saved ? "Saved" : "Confirm and save"}</button>
            </div>
            <div className="mt-3 max-h-[380px] overflow-y-auto">
              <table className="w-full text-sm"><thead className="sticky top-0 bg-white text-left text-xs text-slate2-500"><tr><th className="py-1 font-medium">Day</th><th className="font-medium">Meal</th><th className="font-medium">Dish</th><th /></tr></thead>
                <tbody>{menu.cells.map((c, i) => {
                  const low = c.confidenceScore < LOW_CONFIDENCE;
                  return <tr key={i} className={`border-t border-slate2-100 ${low ? "bg-[#FEF3C7]/60" : ""}`}>
                    <td className="py-1 pr-2">{c.day}</td><td className="pr-2 capitalize">{c.mealSlot}</td>
                    <td className="pr-2"><input aria-label={`Dish for ${c.day} ${c.mealSlot}`} className="field !py-1" maxLength={80} value={c.dishName} onChange={(e) => { edit(i, e.target.value); setSaved(false); }} />{low && <span className="text-[11px] text-[#8A4B08]">Hard to read, please check</span>}</td>
                    <td><button className="text-xs text-slate2-500 hover:text-[#A3281C]" aria-label={`Remove ${c.dishName}`} onClick={() => { remove(i); setSaved(false); }}>Remove</button></td></tr>;
                })}</tbody></table>
            </div>
          </section>
        )}
        {plan && (
          <section className="card p-4">
            <h3 className="font-display text-lg font-bold">Your week</h3>
            <p className="text-xs text-slate2-500">{formatINR(plan.plan.plannedPaise)} planned of {formatINR(plan.plan.budgetPaise)}{plan.source === "mock" ? " · simulated prices" : ""}</p>
            <div className="mt-3 space-y-3">
              {plan.plan.days.map((d) => {
                const interesting = d.slots.filter((s) => s.status !== "mess_covered" || s.messDishes.length > 0);
                if (interesting.length === 0) return null;
                return <div key={d.day}><h4 className="text-sm font-semibold">{d.day}</h4>
                  <ul className="mt-1 space-y-1">{interesting.map((s) => (
                    <li key={s.slot} className="rounded-lg bg-slate2-50 px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2"><span className="capitalize">{s.slot}: {s.messDishes.join(", ") || "nothing read"}</span>
                        {s.status === "swiggy_suggested" && s.money ? <StatusBadge status={s.money.status} /> : <span className="text-xs text-slate2-500">{STATUS_TEXT[s.status]}</span>}</div>
                      {s.suggestion && <p className="mt-0.5 text-xs text-slate2-700">Order {s.suggestion.name} ({formatINR(s.suggestion.pricePaise)}). {s.suggestion.reason}.</p>}
                      {s.notes.map((n, i) => <p key={i} className="mt-0.5 text-xs text-[#8A4B08]">{n}</p>)}
                    </li>))}</ul></div>;
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
