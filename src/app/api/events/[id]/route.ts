import { evaluateEvent } from "@/lib/events";
import { loadRestaurants } from "@/lib/mcp/client";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
import { EventActionBody } from "@/lib/schemas";
import { evaluatePermission, transition, type ApprovalAction } from "@/lib/rulebook";
import { db, type ReceiptPack, type StoredEvent } from "@/lib/store";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;
const find = (id: string): StoredEvent => {
  if (!UUID.test(id)) throw new HttpError(404, "not_found", "That event doesn't exist.");
  const ev = db().events.get(id);
  if (!ev) throw new HttpError(404, "not_found", "That event doesn't exist.");
  return ev;
};

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => handle(req, { name: "events.get", rate: { limit: 60, windowMs: 60_000 } }, async () => ({ event: find((await params).id) }));

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => handle(req, { name: "events.action", rate: { limit: 30, windowMs: 60_000 }, body: EventActionBody, maxBodyBytes: 8 * 1024 }, async ({ body, session }) => {
  const s = session!;
  const ev = find((await params).id);
  const soc = db().societies.get(ev.societyId)!;
  const { restaurants } = await loadRestaurants();

  if (body.action === "pay") {
    if (ev.receipt) return { event: ev, receipt: ev.receipt, idempotent: true }; // paying twice never debits twice
    const check = evaluateEvent(ev, soc, "place", s.role, restaurants);
    const spend = evaluatePermission({ stage: "place", actorRole: s.role, action: "spend_wallet", totalPaise: ev.totalPaise, autoApproveBelowPaise: ev.autoApproveBelowPaise, eventStatus: ev.status, wallet: { balancePaise: soc.walletPaise }, ...(body.split ? { split: { memberSharesPaise: body.split } } : {}) });
    if (spend.status === "block") throw new HttpError(403, "forbidden", spend.reason, { result: spend });
    const blocked = check.checks.find((c) => c.status === "block");
    if (blocked) throw new HttpError(409, "rulebook_blocked", blocked.reason, { result: blocked });
    soc.walletPaise -= ev.totalPaise;
    const byRest = new Map<string, ReceiptPack["byRestaurant"][number]>();
    for (const l of ev.lines) { const g = byRest.get(l.restaurantId) ?? { restaurantId: l.restaurantId, lines: [] }; g.lines.push({ name: l.name, qty: l.qty, unitPaise: l.unitPaise }); byRest.set(l.restaurantId, g); }
    ev.receipt = {
      packId: crypto.randomUUID(), simulated: true, generatedAt: new Date().toISOString(), eventName: ev.name, headcount: ev.brief.headcount,
      byRestaurant: [...byRest.values()], fees: ev.fees, totalPaise: ev.totalPaise, perHeadPaise: Math.ceil(ev.totalPaise / ev.brief.headcount),
      paidFrom: "Society wallet (simulated)",
      notes: ["Simulated receipt pack: no real order was placed and no real money moved.", "A GST invoice depends on Swiggy's finance systems and isn't produced here.", "Swiggy MCP has no refund or cancel tool, so recovery is a proposal."],
    };
    ev.rulebook = check;
    return { event: ev, receipt: ev.receipt, walletPaise: soc.walletPaise };
  }

  const action = body.action as ApprovalAction;
  if (action === "submit") {
    const fresh = evaluateEvent(ev, soc, "plan", s.role, restaurants);
    ev.rulebook = fresh;
    const hard = fresh.checks.find((c) => (c.check === "time" || c.check === "money") && c.status === "block");
    if (hard) throw new HttpError(409, "rulebook_blocked", `Fix this before sending for approval: ${hard.reason}`, { result: hard });
  }
  const t = transition(ev, action, { id: s.pid, role: s.role }, body.comment);
  if (!t.ok) throw new HttpError(403, "forbidden", t.result.reason, { result: t.result });
  Object.assign(ev, t.event);
  ev.rulebook = evaluateEvent(ev, soc, "plan", s.role, restaurants);
  return { event: ev, ...(t.note ? { note: t.note } : {}) };
});
