import { getConfig } from "@/lib/config";
import { evaluateEvent } from "@/lib/events";
import { loadRestaurants } from "@/lib/mcp/client";
import { rupeesToPaise } from "@/lib/money";
import { CAMPUS, getHostelBlock } from "@/lib/campus";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
import { CreateEventBody } from "@/lib/schemas";
import { evaluatePermission, planEventBasket, type PlanResult } from "@/lib/rulebook";
import { DEFAULT_SOCIETY_ID, db, type StoredEvent } from "@/lib/store";
import { resolveNow } from "@/lib/demoClock";
export const dynamic = "force-dynamic";

export const GET = (req: Request) => handle(req, { name: "events.list", rate: { limit: 60, windowMs: 60_000 } }, async () => {
  const soc = db().societies.get(DEFAULT_SOCIETY_ID)!;
  const events = [...db().events.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
  return { society: { name: soc.name, walletPaise: soc.walletPaise, autoApproveBelowPaise: soc.autoApproveBelowPaise }, events };
});

export const POST = (req: Request) => handle(req, { name: "events.create", rate: { limit: 15, windowMs: 60_000 }, roles: ["member", "treasurer", "approver"], body: CreateEventBody, maxBodyBytes: 4 * 1024 }, async ({ body, session }) => {
  const s = session!;
  const perm = evaluatePermission({ stage: "plan", actorRole: s.role, action: "propose", totalPaise: 0, autoApproveBelowPaise: 0, eventStatus: "draft" });
  if (perm.status === "block") throw new HttpError(403, "forbidden", perm.reason, { result: perm });
  const blockId = body.hostelBlockId ?? s.hostelBlockId;
  if (!getHostelBlock(blockId)) throw new HttpError(422, "invalid_input", `hostelBlockId: choose one of ${CAMPUS.hostelBlocks.map((b) => b.id).join(", ")}.`);
  const cfg = getConfig();
  const realNow = Date.now();
  const nowMs = resolveNow(body.nowIso, cfg.appMode, realNow);
  const { restaurants, source, fallbackReason } = await loadRestaurants();
  let plan: PlanResult;
  try { plan = planEventBasket({ headcount: body.headcount, dietMix: body.dietMix }, restaurants); }
  catch (e) { throw new HttpError(422, "invalid_input", e instanceof RangeError ? e.message : "Couldn't plan that headcount and dietary mix."); }
  if (plan.lines.length === 0) throw new HttpError(422, "no_basket", "No open restaurant could take this order right now.");
  const soc = db().societies.get(DEFAULT_SOCIETY_ID)!;
  const ev: StoredEvent = {
    id: crypto.randomUUID(), societyId: soc.id, name: body.name, createdAt: new Date(realNow).toISOString(),
    createdBy: { id: s.pid, role: s.role, label: s.label },
    status: "draft", totalPaise: 0, autoApproveBelowPaise: soc.autoApproveBelowPaise, history: [],
    brief: { headcount: body.headcount, dietMix: body.dietMix, totalCapPaise: rupeesToPaise(body.totalCapRupees), perHeadCapPaise: rupeesToPaise(body.perHeadCapRupees), hostelBlockId: blockId, ...(body.targetArrivalIso ? { targetArrivalMs: Date.parse(body.targetArrivalIso) } : {}) },
    clockOffsetMs: nowMs - realNow,
    lines: plan.lines, fees: plan.fees, legs: plan.legs, notes: plan.notes, unfulfilled: plan.unfulfilled,
    rulebook: undefined as never,
  };
  ev.totalPaise = plan.lines.reduce((n, l) => n + l.unitPaise * l.qty, 0) + plan.fees.taxesPaise + plan.fees.packagingPaise + plan.fees.deliveryPaise + plan.fees.platformPaise;
  ev.rulebook = evaluateEvent(ev, soc, "plan", s.role, restaurants, realNow);
  db().events.set(ev.id, ev);
  return { event: ev, source, ...(fallbackReason ? { fallbackReason } : {}) };
});
