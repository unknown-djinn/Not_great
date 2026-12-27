import { describe, expect, it } from "vitest";
import { evaluateCampusRulebook, evaluatePermission, transition, validateSplit, type ApprovalSubject, type PermissionInput } from "@/lib/rulebook";
import { fees, line } from "./helpers";
import { ist } from "./helpers";

const base: PermissionInput = { stage: "plan", actorRole: "member", action: "evaluate", totalPaise: 300000, autoApproveBelowPaise: 150000, eventStatus: "draft" };
const subject = (over: Partial<ApprovalSubject> = {}): ApprovalSubject => ({ status: "draft", totalPaise: 300000, autoApproveBelowPaise: 150000, history: [], ...over });

describe("Permission: Society Desk", () => {
  it("auto-approves small orders", () => expect(evaluatePermission({ ...base, totalPaise: 100000 })).toMatchObject({ status: "pass", diagnostics: { autoApprove: true } }));
  it("above the threshold: warns while planning, blocks at placement, passes once approved", () => {
    expect(evaluatePermission(base).status).toBe("warn");
    expect(evaluatePermission({ ...base, stage: "place" }).status).toBe("block");
    expect(evaluatePermission({ ...base, stage: "place", eventStatus: "approved" }).status).toBe("pass");
    expect(evaluatePermission({ ...base, eventStatus: "rejected" }).status).toBe("block");
  });
  it("only approvers can approve, request changes or reject, and only on pending orders", () => {
    for (const action of ["approve", "request_changes", "reject"] as const) {
      expect(evaluatePermission({ ...base, action, actorRole: "member", eventStatus: "pending_approval" }).status).toBe("block");
      expect(evaluatePermission({ ...base, action, actorRole: "approver", eventStatus: "pending_approval" }).status).toBe("pass");
      expect(evaluatePermission({ ...base, action, actorRole: "approver", eventStatus: "draft" }).status).toBe("block");
    }
  });
  it("approvers can't propose their own orders", () => {
    expect(evaluatePermission({ ...base, action: "propose", actorRole: "approver" }).status).toBe("block");
    expect(evaluatePermission({ ...base, action: "propose", actorRole: "member" }).status).toBe("pass");
  });
  it("wallet: only the treasurer spends, and only with enough balance", () => {
    const w = { ...base, action: "spend_wallet" as const, stage: "place" as const };
    expect(evaluatePermission({ ...w, actorRole: "member", wallet: { balancePaise: 10_000_000 } }).status).toBe("block");
    const short = evaluatePermission({ ...w, actorRole: "treasurer", wallet: { balancePaise: 100000 } });
    expect(short.status).toBe("block"); expect(short.reason).toMatch(/short/); expect(short.alternatives[0]?.kind).toBe("top_up_wallet");
    expect(evaluatePermission({ ...w, actorRole: "treasurer", wallet: { balancePaise: 300000 } }).status).toBe("pass");
  });
  it("member split must add up exactly to the total", () => {
    expect(validateSplit(1000, [334, 333, 333]).ok).toBe(true);
    expect(validateSplit(1000, [334, 333, 332])).toEqual({ ok: false, diffPaise: -1 });
    expect(validateSplit(1000, [-5, 1005]).ok).toBe(false);
    const r = evaluatePermission({ ...base, action: "spend_wallet", actorRole: "treasurer", wallet: { balancePaise: 999999 }, split: { memberSharesPaise: [100000, 100000] } });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/add up exactly/);
  });
});

describe("Approval state machine", () => {
  const member = { id: "m", role: "member" as const }, approver = { id: "a", role: "approver" as const }, treasurer = { id: "t", role: "treasurer" as const };
  it("member submits, approver approves, with history kept", () => {
    const s1 = transition(subject(), "submit", member);
    expect(s1.ok && s1.event.status).toBe("pending_approval");
    const s2 = s1.ok && transition(s1.event, "approve", approver);
    expect(s2 && s2.ok && s2.event.status).toBe("approved"); expect(s2 && s2.ok && s2.event.history).toHaveLength(2);
  });
  it("small orders skip approval", () => { const r = transition(subject({ totalPaise: 100000 }), "submit", treasurer); expect(r.ok && r.event.status).toBe("approved"); expect(r.ok && r.note).toMatch(/Auto-approved/); });
  it("a member can't approve, an approver can't submit, and approvals can't be repeated", () => {
    const pending = subject({ status: "pending_approval" });
    expect(transition(pending, "approve", member).ok).toBe(false);
    expect(transition(subject(), "submit", approver).ok).toBe(false);
    const done = transition(pending, "approve", approver); expect(done.ok).toBe(true);
    expect(done.ok && transition(done.event, "approve", approver).ok).toBe(false);
  });
  it("request_changes loops: needs a comment, then re-submit, then approve", () => {
    const pending = subject({ status: "pending_approval" });
    expect(transition(pending, "request_changes", approver).ok).toBe(false);
    expect(transition(pending, "reject", approver, "  ").ok).toBe(false);
    const c = transition(pending, "request_changes", approver, "Cut the budget");
    expect(c.ok && c.event.status).toBe("changes_requested");
    const re = c.ok && transition(c.event, "submit", member); expect(re && re.ok && re.event.status).toBe("pending_approval");
    expect(re && re.ok && transition(re.event, "approve", approver).ok).toBe(true);
  });
  it("rejected is final, and it doesn't mutate the input object", () => {
    const pending = subject({ status: "pending_approval" });
    const r = transition(pending, "reject", approver, "Not this month");
    expect(pending.status).toBe("pending_approval"); expect(pending.history).toHaveLength(0);
    expect(r.ok && transition(r.event, "submit", member).ok).toBe(false);
  });
});

describe("Campus Rulebook: one engine, three checks", () => {
  const input = (over = {}) => ({ time: { nowMs: ist(18, 0), hostelBlockId: "HB-A", legs: [{ restaurantId: "r", prepMins: 18, travelMins: 9 }] }, money: { lines: [line()], fees: fees(), policy: { kind: "personal" as const, limitPaise: 30000, spentPaise: 0 } }, ...over });
  it("a personal order needs no approval, and overall is the worst of the three", () => {
    const ok = evaluateCampusRulebook(input()); expect(ok.checks.map((c) => c.check)).toEqual(["permission", "time", "money"]); expect(ok.overall).toBe("pass"); expect(ok.traceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(evaluateCampusRulebook(input({ time: { nowMs: ist(18, 25), hostelBlockId: "HB-A", legs: [{ restaurantId: "r", prepMins: 18, travelMins: 9 }] } })).overall).toBe("block");
    expect(evaluateCampusRulebook(input({ money: { lines: [line()], fees: fees(), policy: { kind: "personal", limitPaise: 15000, spentPaise: 0 } } })).overall).toBe("warn");
  });
});
