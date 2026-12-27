import { beforeEach, describe, expect, it } from "vitest";
import { istIso } from "@/components/api";
import * as catalogRoute from "@/app/api/catalog/route";
import * as diagRoute from "@/app/api/diagnostics/route";
import * as eventAction from "@/app/api/events/[id]/route";
import * as events from "@/app/api/events/route";
import * as evalRoute from "@/app/api/rulebook/evaluate/route";
import * as mcpRoute from "@/app/api/mcp/[tool]/route";
import * as messDigitise from "@/app/api/mess-menu/digitise/route";
import * as messPlan from "@/app/api/mess-menu/plan/route";
import * as messRoute from "@/app/api/mess-menu/route";
import * as sessionRoute from "@/app/api/session/route";
import { __resetRateLimitForTests } from "@/lib/security/rateLimit";
import { PERSONAS, cookieName, issueSession } from "@/lib/security/session";
import { __resetDbForTests } from "@/lib/store";
import { __clearLogForTests } from "@/lib/diagnostics";

const H = { host: "localhost", origin: "http://localhost" };
const as = (i: number) => { const token = issueSession(PERSONAS[i]!); return { cookie: `${cookieName()}=${token}` }; };
const MEMBER = 0, TREASURER = 1, APPROVER = 2;
const call = (h: (r: Request, c?: any) => Promise<Response>, method: string, who: Record<string, string> | null, body?: unknown, ctx?: unknown, extra: Record<string, string> = {}) =>
  h(new Request("http://localhost/api/x", { method, headers: { ...(method === "GET" ? {} : H), ...(who ?? {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), ctx);
const id = (v: string) => ({ params: Promise.resolve({ id: v }) });

const briefBody = (over: object = {}) => ({ name: "Friday workshop", headcount: 60, dietMix: { veg: 40, nonVeg: 15, jain: 5 }, totalCapRupees: 9000, perHeadCapRupees: 150, targetArrivalIso: istIso("18:45"), nowIso: istIso("17:30"), ...over });
beforeEach(() => { __resetDbForTests(); __resetRateLimitForTests(); __clearLogForTests(); });

describe("Demo story 1: society event, end to end", () => {
  it("plan, submit, approve, pay (once), receipt, with the right person at each step", async () => {
    const memberCookie = as(MEMBER), approverCookie = as(APPROVER), treasurerCookie = as(TREASURER);
    const created = await call(events.POST, "POST", memberCookie, briefBody());
    expect(created.status).toBe(200);
    const { event } = await created.json();
    expect(event.status).toBe("draft"); expect(event.lines.length).toBeGreaterThan(0);
    expect(event.rulebook.checks.map((c: any) => c.check)).toEqual(["permission", "time", "money"]);
    expect(event.rulebook.checks[0].status).toBe("warn"); // above the auto-approve limit: needs a sign-off
    expect(event.rulebook.checks[2].status).not.toBe("block");

    // an approver can't approve a draft; a member can't approve at all
    expect((await call(eventAction.POST, "POST", approverCookie, { action: "approve" }, id(event.id))).status).toBe(403);
    const sub = await call(eventAction.POST, "POST", memberCookie, { action: "submit" }, id(event.id));
    expect(sub.status).toBe(200); expect((await sub.json()).event.status).toBe("pending_approval");
    expect((await call(eventAction.POST, "POST", memberCookie, { action: "approve" }, id(event.id))).status).toBe(403);

    // approver needs a comment to reject
    expect((await call(eventAction.POST, "POST", approverCookie, { action: "reject" }, id(event.id))).status).toBe(403);
    const appr = await call(eventAction.POST, "POST", approverCookie, { action: "approve", comment: "Fine" }, id(event.id));
    expect((await appr.json()).event.status).toBe("approved");

    // only the treasurer pays
    expect((await call(eventAction.POST, "POST", memberCookie, { action: "pay" }, id(event.id))).status).toBe(403);
    const paid = await call(eventAction.POST, "POST", treasurerCookie, { action: "pay" }, id(event.id));
    const pj = await paid.json(); expect(paid.status).toBe(200); expect(pj.receipt.simulated).toBe(true); expect(pj.receipt.notes.join(" ")).toMatch(/no real order/i);
    expect(pj.walletPaise).toBe(1_000_000 - event.totalPaise);

    // paying again is idempotent: the wallet is not debited twice
    const again = await (await call(eventAction.POST, "POST", treasurerCookie, { action: "pay" }, id(event.id))).json();
    expect(again.idempotent).toBe(true); expect((await (await call(events.GET, "GET", memberCookie)).json()).society.walletPaise).toBe(pj.walletPaise);
  });

  it("an approver can't propose; a small order is auto-approved on submit", async () => {
    expect((await call(events.POST, "POST", as(APPROVER), briefBody())).status).toBe(403);
    const { event } = await (await call(events.POST, "POST", as(MEMBER), briefBody({ headcount: 4, dietMix: { veg: 4, nonVeg: 0, jain: 0 }, totalCapRupees: 2000, perHeadCapRupees: 500 }))).json();
    expect(event.totalPaise).toBeLessThan(150_000);
    const s = await (await call(eventAction.POST, "POST", as(MEMBER), { action: "submit" }, id(event.id))).json(); expect(s.event.status).toBe("approved"); expect(s.note).toMatch(/Auto-approved/);
  });

  it("won't send an order for approval that already misses the cutoff or the budget", async () => {
    const late = await (await call(events.POST, "POST", as(MEMBER), briefBody({ nowIso: istIso("18:50") }))).json();
    expect(late.event.rulebook.checks[1].status).toBe("block");
    const r = await call(eventAction.POST, "POST", as(MEMBER), { action: "submit" }, id(late.event.id)); expect(r.status).toBe(409); expect((await r.json()).error.code).toBe("rulebook_blocked");
    const poor = await (await call(events.POST, "POST", as(MEMBER), briefBody({ totalCapRupees: 1000 }))).json();
    expect(poor.event.rulebook.checks[2].status).toBe("block");
    expect((await call(eventAction.POST, "POST", as(MEMBER), { action: "submit" }, id(poor.event.id))).status).toBe(409);
  });

  it("can't pay while unapproved, and an unknown or malformed event id is a clean 404", async () => {
    const { event } = await (await call(events.POST, "POST", as(MEMBER), briefBody())).json();
    const r = await call(eventAction.POST, "POST", as(TREASURER), { action: "pay" }, id(event.id)); expect(r.status).toBe(409);
    for (const bad of ["../../etc/passwd", "00000000-0000-0000-0000-000000000000", "x"]) expect((await call(eventAction.GET, "GET", as(MEMBER), undefined, id(bad))).status).toBe(404);
  });
});

describe("Demo story 2: late order and the one-tap swap", () => {
  const late = (over: object = {}) => ({ restaurantId: "r-tiffin", lines: [{ itemId: "tt-meals", qty: 1 }], budget: { limitRupees: 140, spentRupees: 0 }, nowIso: istIso("18:20"), ...over });
  it("takes prices from the server, flags the tight cutoff, and swaps to get under budget", async () => {
    const a = await (await call(evalRoute.POST, "POST", as(MEMBER), late())).json();
    expect(a.cart.lines[0].unitPaise).toBe(9000); expect(a.rulebook.checks[1].status).toBe("warn"); expect(a.rulebook.checks[2].status).toBe("block");
    const b = await (await call(evalRoute.POST, "POST", as(MEMBER), late({ applySwaps: true }))).json();
    expect(b.swapApplied).toBe(true); expect(b.cart.lines[0].name).toBe("Aloo Paratha Combo"); expect(b.rulebook.checks[2].status).not.toBe("block");
  });
  it("uses the signed-in person's hostel block: the same order passes for block B", async () => {
    const b = await (await call(evalRoute.POST, "POST", as(TREASURER), late({ budget: { limitRupees: 500, spentRupees: 0 } }))).json();
    expect(b.rulebook.checks[1].status).toBe("pass"); // HB-B cutoff is 21:00
  });
  it("ignores client-supplied prices, roles and unknown fields; rejects unknown items and closed restaurants", async () => {
    expect((await call(evalRoute.POST, "POST", as(MEMBER), late({ lines: [{ itemId: "tt-meals", qty: 1, pricePaise: 1 }] }))).status).toBe(422);
    expect((await call(evalRoute.POST, "POST", as(MEMBER), late({ hostelBlockId: "HB-B" }))).status).toBe(422);
    expect((await call(evalRoute.POST, "POST", as(MEMBER), late({ lines: [{ itemId: "nope", qty: 1 }] }))).status).toBe(422);
    expect((await call(evalRoute.POST, "POST", as(MEMBER), late({ lines: [{ itemId: "tt-meals", qty: 999 }] }))).status).toBe(422);
    const closed = await (await call(evalRoute.POST, "POST", as(MEMBER), late({ restaurantId: "r-late", lines: [{ itemId: "lc-sand", qty: 1 }] }))).json();
    expect(closed.rulebook.checks[2].status).toBe("block"); expect(closed.rulebook.checks[2].reason).toMatch(/Late Cafe/);
  });
  it("rejects a simulated clock more than 36 hours away", async () => { expect((await call(evalRoute.POST, "POST", as(MEMBER), late({ nowIso: new Date(Date.now() + 5 * 86_400_000).toISOString() }))).status).toBe(422); });
  it("serves the catalogue only to signed-in people", async () => { expect((await call(catalogRoute.GET, "GET", null)).status).toBe(401); expect((await (await call(catalogRoute.GET, "GET", as(MEMBER))).json()).restaurants.length).toBeGreaterThan(0); });
});

describe("Demo flow 3: mess menu upload, check, plan", () => {
  const jpegBytes = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 8, 71, 80, 83, 0, 0, 0, 0xff, 0xda, 0, 4, 0, 0, 1, 2, 0xff, 0xd9]);
  const upload = (bytes: Uint8Array, type = "image/jpeg", who = as(MEMBER)) => { const fd = new FormData(); fd.append("photo", new File([bytes], "menu.jpg", { type })); return messDigitise.POST(new Request("http://localhost/x", { method: "POST", headers: { ...H, ...who }, body: fd })); };

  it("photo, sample read, edit, save, plan, delete", async () => {
    const d = await upload(jpegBytes()); const dj = await d.json();
    expect(d.status).toBe(200); expect(dj.mode).toBe("mock"); expect(dj.note).toMatch(/Sample menu/); expect(dj.menu.verified).toBe(false);
    const who = as(MEMBER);
    // the plan refuses to run before the menu is saved, and before hard-to-read cells are reviewed
    expect((await call(messPlan.POST, "POST", who, { diet: "veg", weeklyBudgetRupees: 600, skipped: [], closed: [], wantProtein: true })).status).toBe(409);
    const saved = await call(messRoute.PUT, "PUT", who, { menu: dj.menu }); expect((await saved.json()).menu.verified).toBe(true);
    const plan = await (await call(messPlan.POST, "POST", who, { diet: "veg", weeklyBudgetRupees: 600, skipped: [{ day: "Mon", slot: "dinner" }], closed: [], wantProtein: true })).json();
    expect(plan.ok).toBe(true); expect(plan.plan.days).toHaveLength(7);
    expect((await (await call(messRoute.GET, "GET", who)).json()).menu).not.toBeNull();
    await call(messRoute.DELETE, "DELETE", who, undefined);
    expect((await (await call(messRoute.GET, "GET", who)).json()).menu).toBeNull();
  });
  it("one person's menu is invisible to another session", async () => {
    const a = as(MEMBER); const dj = await (await upload(jpegBytes(), "image/jpeg", a)).json();
    await call(messRoute.PUT, "PUT", a, { menu: dj.menu });
    expect((await (await call(messRoute.GET, "GET", as(MEMBER))).json()).menu).toBeNull();
  });
  it("rejects spoofed, oversized, script-carrying and non-image uploads, and logs the rejection safely", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(svg, "image/png")).status).toBe(422);
    expect((await upload(jpegBytes(), "image/png")).status).toBe(422); // declared type disagrees with the bytes
    expect((await upload(Uint8Array.from([...jpegBytes(), ...new TextEncoder().encode("<script>x</script>")]))).status).toBe(422);
    const big = new Uint8Array(6 * 1024 * 1024).fill(0xff); big.set([0xff, 0xd8, 0xff]); expect((await upload(big)).status).toBe(413);
    const who = as(MEMBER); await upload(svg, "image/png", who);
    const log = await (await call(diagRoute.GET, "GET", who)).json(); expect(log.entries.some((e: any) => e.code === "upload_rejected")).toBe(true); expect(JSON.stringify(log)).not.toMatch(/<svg|alert\(1\)/);
  });
  it("reads pasted text as a fallback, and refuses text that holds no menu lines", async () => {
    const ok = await call(messDigitise.POST, "POST", as(MEMBER), { text: "Mon | Lunch | Dal, Rice" }); expect((await ok.json()).menu.cells).toHaveLength(2);
    expect((await call(messDigitise.POST, "POST", as(MEMBER), { text: "just some words" })).status).toBe(422);
    expect((await call(messDigitise.POST, "POST", as(MEMBER), { text: "x".repeat(30_000) })).status).toBe(413);
  });
  it("the saved menu is re-sanitised on the server even if the browser sends markup", async () => {
    const who = as(MEMBER);
    const r = await (await call(messRoute.PUT, "PUT", who, { menu: { cells: [{ day: "Mon", mealSlot: "lunch", dishName: "<img src=x onerror=alert(1)>Dal", confidenceScore: 1 }], source: "manual", verified: false } })).json();
    expect(r.menu.cells[0].dishName).toBe("Dal");
  });
});

describe("session, MCP proxy and diagnostics", () => {
  it("demo login sets a hardened cookie and ignores a role sent by the browser", async () => {
    const r = await call(sessionRoute.POST, "POST", null, { personaId: "p-member" }); const sc = r.headers.get("set-cookie")!;
    expect(r.status).toBe(200); expect(sc).toMatch(/HttpOnly/); expect(sc).toMatch(/SameSite=Strict/);
    expect((await call(sessionRoute.POST, "POST", null, { personaId: "p-member", role: "approver" })).status).toBe(422);
    expect((await call(sessionRoute.POST, "POST", null, { personaId: "p-root" })).status).toBe(422);
  });
  it("login is rate limited", async () => { const codes: number[] = []; for (let i = 0; i < 12; i++) codes.push((await call(sessionRoute.POST, "POST", null, { personaId: "nope" })).status); expect(codes.slice(-2)).toEqual([429, 429]); });
  it("session GET never reveals the secret, and lists only safe persona fields", async () => { const j = await (await call(sessionRoute.GET, "GET", null)).json(); expect(JSON.stringify(j)).not.toMatch(/secret|token/i); expect(Object.keys(j.personas[0]).sort()).toEqual(["id", "label", "role"]); });
  it("MCP proxy: read tools work, ordering and unknown tools are blocked, huge args refused", async () => {
    const t = (tool: string, args: object = {}) => call(mcpRoute.POST, "POST", as(MEMBER), { args }, { params: Promise.resolve({ tool }) });
    const ok = await t("search_restaurants"); expect(ok.status).toBe(200); expect((await ok.json()).source).toBe("mock");
    for (const tool of ["place_food_order", "cancel_order", "__proto__", "../admin"]) expect((await t(tool)).status).toBe(403);
    expect((await t("search_menu", { query: "x".repeat(5000) })).status).toBe(422);
    expect((await call(mcpRoute.POST, "POST", null, { args: {} }, { params: Promise.resolve({ tool: "get_addresses" }) })).status).toBe(401);
  });
  it("every data route refuses anonymous callers and cross-site writes", async () => {
    for (const [h, m] of [[events.GET, "GET"], [events.POST, "POST"], [messRoute.GET, "GET"], [messPlan.POST, "POST"], [diagRoute.GET, "GET"], [evalRoute.POST, "POST"]] as const) {
      expect((await call(h as never, m, null, m === "GET" ? undefined : {})).status).toBe(401);
      if (m !== "GET") expect((await call(h as never, m, as(MEMBER), {}, undefined, { origin: "https://evil.test" })).status).toBe(403);
    }
  });
});
