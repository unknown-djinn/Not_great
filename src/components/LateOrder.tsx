"use client";
import { useEffect, useState } from "react";
import { formatINR } from "@/lib/money";
import type { RulebookResult } from "@/lib/rulebook/index";
import type { CartLine, Fees, RestaurantOption } from "@/lib/types";
import { api, errMsg, istIso } from "./api";
import { useApp } from "./AppShell";
import { CheckCard, ErrorNote, GateTimeline, StatusBadge } from "./ui";

interface Catalog { source: "live" | "mock"; fallbackReason?: string; restaurants: RestaurantOption[] }
interface Eval { rulebook: RulebookResult; cart: { restaurant: string; lines: CartLine[]; fees: Fees }; swapApplied: boolean; source: string }

export function LateOrder() {
  const { me, mode, trace } = useApp();
  const [cat, setCat] = useState<Catalog | null>(null);
  const [rid, setRid] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [limit, setLimit] = useState(300);
  const [spent, setSpent] = useState(120);
  const [now, setNow] = useState("18:20");
  const [out, setOut] = useState<Eval | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api<Catalog>("/api/catalog").then((c) => { setCat(c); setRid(c.restaurants.find((r) => r.open)?.id ?? ""); }).catch((e) => setErr(errMsg(e))); }, []);
  const r = cat?.restaurants.find((x) => x.id === rid);

  const check = async (applySwaps = false) => {
    if (!r) return;
    const lines = Object.entries(qty).filter(([, q]) => q > 0).map(([itemId, q]) => ({ itemId, qty: q }));
    if (lines.length === 0) { setErr("Add at least one item first."); return; }
    setBusy(true); setErr(null);
    try {
      const res = await api<Eval>("/api/rulebook/evaluate", { json: { restaurantId: r.id, lines, budget: { limitRupees: limit, spentRupees: spent }, applySwaps, ...(mode.app === "demo" ? { nowIso: istIso(now) } : {}) } });
      setOut(res); trace(`Late order: ${r.name}`, res.rulebook);
      if (res.swapApplied) setQty(Object.fromEntries(res.cart.lines.map((l) => [l.itemId, l.qty])));
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const money = out?.rulebook.checks.find((c) => c.check === "money");
  const time = out?.rulebook.checks.find((c) => c.check === "time");
  const canSwap = !!money && money.status !== "pass" && Array.isArray(money.diagnostics.swaps) && (money.diagnostics.swaps as unknown[]).length > 0;
  const final = out ? out.cart.lines.reduce((n, l) => n + l.unitPaise * l.qty, 0) + out.cart.fees.taxesPaise + out.cart.fees.packagingPaise + out.cart.fees.deliveryPaise + out.cart.fees.platformPaise : 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
      <section className="card space-y-3 p-4">
        <div><h2 className="font-display text-lg font-bold">Order near the cutoff</h2><p className="text-xs text-slate2-500">Demo story 2: gate check plus budget guard with a one-tap swap.</p></div>
        {cat?.source === "mock" && <p className="rounded-lg bg-slate2-50 px-3 py-2 text-xs text-slate2-700">Showing simulated restaurants. {cat.fallbackReason}</p>}
        <div><label className="label" htmlFor="lo-r">Restaurant</label>
          <select id="lo-r" className="field" value={rid} onChange={(e) => { setRid(e.target.value); setQty({}); setOut(null); }}>{cat?.restaurants.map((x) => <option key={x.id} value={x.id} disabled={!x.open}>{x.name}{x.open ? "" : " (closed)"}</option>)}</select></div>
        <ul className="divide-y divide-slate2-100">
          {r?.menu.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <div><span className={m.available ? "" : "text-slate2-500 line-through"}>{m.name}</span><span className="ml-2 text-xs text-slate2-500">{formatINR(m.pricePaise)} · {m.diet}</span></div>
              <div className="flex items-center gap-1" role="group" aria-label={`Quantity of ${m.name}`}>
                <button className="btn-ghost !px-2.5 !py-1" aria-label={`Fewer ${m.name}`} onClick={() => setQty({ ...qty, [m.id]: Math.max(0, (qty[m.id] ?? 0) - 1) })}>−</button>
                <span className="w-6 text-center tabular-nums">{qty[m.id] ?? 0}</span>
                <button className="btn-ghost !px-2.5 !py-1" aria-label={`More ${m.name}`} disabled={!m.available} onClick={() => setQty({ ...qty, [m.id]: Math.min(50, (qty[m.id] ?? 0) + 1) })}>+</button>
              </div>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="lo-lim">Budget (₹)</label><input id="lo-lim" type="number" min={0} className="field" value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></div>
          <div><label className="label" htmlFor="lo-sp">Already spent (₹)</label><input id="lo-sp" type="number" min={0} className="field" value={spent} onChange={(e) => setSpent(Number(e.target.value))} /></div>
        </div>
        {mode.app === "demo" && <div><label className="label" htmlFor="lo-now">Pretend it's now ({me.hostelBlockId} cutoff applies)</label><input id="lo-now" type="time" className="field" value={now} onChange={(e) => setNow(e.target.value)} /></div>}
        <button className="btn-primary w-full" disabled={busy || !r} onClick={() => check(false)}>{busy ? "Checking…" : "Check my order"}</button>
      </section>

      <div className="space-y-4">
        <ErrorNote message={err} />
        {!out ? <div className="card grid min-h-[260px] place-items-center p-8 text-center text-sm text-slate2-500">Choose items and check them against your hostel block's gate cutoff and budget.</div> : (
          <>
            <section className="card p-4">
              <div className="flex items-start justify-between"><div><h3 className="font-display text-lg font-bold">{out.cart.restaurant}</h3><p className="text-xs text-slate2-500">True final price {formatINR(final)}</p></div><StatusBadge status={out.rulebook.overall} /></div>
              {time && <div className="mt-4"><GateTimeline time={time} /></div>}
              <ul className="mt-3 text-sm">{out.cart.lines.map((l) => <li key={l.lineId} className="flex justify-between py-0.5"><span>{l.qty} × {l.name}</span><span>{formatINR(l.unitPaise * l.qty)}</span></li>)}</ul>
              {out.swapApplied && <p className="mt-2 rounded-lg bg-[#E6F5EC] px-3 py-2 text-sm text-[#14663A]">Swap applied and everything was checked again.</p>}
            </section>
            <div className="grid gap-3 md:grid-cols-3">{out.rulebook.checks.map((c) => <CheckCard key={c.check} check={c} />)}</div>
            {canSwap && <button className="btn-primary" disabled={busy} onClick={() => check(true)}>Apply the cheaper swap</button>}
          </>
        )}
      </div>
    </div>
  );
}
