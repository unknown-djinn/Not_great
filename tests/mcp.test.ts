import { describe, expect, it, vi } from "vitest";
import { FallbackMcpClient, HttpMcpClient, McpError, MIN_POLL_MS, MockMcpClient, PollGate, isMcpTool, loadRestaurants, normaliseRestaurants, parseRpcBody } from "@/lib/mcp/client";

const rpc = (id: number, result: unknown) => JSON.stringify({ jsonrpc: "2.0", id, result });
const sse = (id: number, result: unknown) => `event: message\ndata: ${rpc(id, result)}\n\n`;
const json = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "application/json" }, ...init });
/** Queue of responses for initialize, initialized, tools/call. */
const fetchSeq = (...rs: (Response | Error)[]) => { const f = vi.fn(async () => { const r = rs.shift(); if (!r) throw new Error("unexpected extra fetch"); if (r instanceof Error) throw r; return r; }); return f as unknown as typeof fetch & ReturnType<typeof vi.fn>; };
const ok = (toolResult: unknown, call = json) => [json(rpc(1, {}), { headers: { "content-type": "application/json", "mcp-session-id": "s1" } }), new Response(null, { status: 202 }), call(rpc(2, toolResult))];

describe("Swiggy MCP adapter", () => {
  it("never exposes ordering", () => { expect(isMcpTool("place_food_order")).toBe(false); expect(isMcpTool("search_restaurants")).toBe(true); expect(isMcpTool("__proto__")).toBe(false); });

  it("parses JSON and event-stream bodies, and rejects junk", () => {
    expect(parseRpcBody(rpc(2, { a: 1 }), "application/json", 2).result.a).toBe(1);
    expect(parseRpcBody(sse(2, { a: 2 }), "text/event-stream", 2).result.a).toBe(2);
    expect(() => parseRpcBody(sse(9, {}), "text/event-stream", 2)).toThrow(McpError);
    expect(() => parseRpcBody("<html>", "application/json", 2)).toThrow(/isn't JSON/);
  });

  it("does the initialize, initialized, tools/call handshake with the bearer token and session id", async () => {
    const f = fetchSeq(...ok({ structuredContent: { restaurants: [{ id: "r1" }] } }));
    const res = await new HttpMcpClient("https://mcp.example/food", "tok", f).call("search_restaurants", {});
    expect(res).toEqual({ source: "live", data: { restaurants: [{ id: "r1" }] } });
    expect(f).toHaveBeenCalledTimes(3);
    const calls = f.mock.calls as unknown as [string, RequestInit][];
    expect((calls[0]![1].headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect((calls[2]![1].headers as Record<string, string>)["mcp-session-id"]).toBe("s1");
    expect(JSON.parse(calls[2]![1].body as string)).toMatchObject({ method: "tools/call", params: { name: "search_restaurants" } });
    expect(calls[0]![1].redirect).toBe("error");
  });
  it("reads text content as a fallback, and works over event-stream", async () => {
    const t = await new HttpMcpClient("https://x", "t", fetchSeq(...ok({ content: [{ type: "text", text: '{"orders":[]}' }] }))).call("get_food_orders", {});
    expect(t.data).toEqual({ orders: [] });
    const s = await new HttpMcpClient("https://x", "t", fetchSeq(...ok({ structuredContent: { ok: 1 } }, (b) => new Response(sse(2, JSON.parse(b).result), { headers: { "content-type": "text/event-stream" } })))).call("get_food_cart", {});
    expect(s.data).toEqual({ ok: 1 });
  });

  it("classifies 401/403 as auth, 429 as rate-limited with Retry-After, other failures as network", async () => {
    await expect(new HttpMcpClient("https://x", "t", fetchSeq(new Response("", { status: 401 }))).call("get_addresses", {})).rejects.toMatchObject({ kind: "auth" });
    await expect(new HttpMcpClient("https://x", "t", fetchSeq(new Response("", { status: 403 }))).call("get_addresses", {})).rejects.toMatchObject({ kind: "auth" });
    await expect(new HttpMcpClient("https://x", "t", fetchSeq(new Response("", { status: 429, headers: { "retry-after": "17" } }))).call("get_addresses", {})).rejects.toMatchObject({ kind: "rate_limited", retryAfterSec: 17 });
    await expect(new HttpMcpClient("https://x", "t", fetchSeq(new Response("", { status: 503 }))).call("get_addresses", {})).rejects.toMatchObject({ kind: "network", status: 503 });
    await expect(new HttpMcpClient("https://x", "t", fetchSeq(new TypeError("fetch failed"))).call("get_addresses", {})).rejects.toMatchObject({ kind: "network" });
  });
  it("rejects malformed responses: missing structuredContent, non-JSON text, no result, tool errors", async () => {
    const c = (r: unknown) => new HttpMcpClient("https://x", "t", fetchSeq(...ok(r))).call("get_food_cart", {});
    await expect(c({})).rejects.toMatchObject({ kind: "protocol" });
    await expect(c({ content: [{ type: "text", text: "not json" }] })).rejects.toMatchObject({ kind: "protocol" });
    await expect(c({ isError: true, content: [] })).rejects.toMatchObject({ kind: "tool" });
    const noResult = new HttpMcpClient("https://x", "t", fetchSeq(json(rpc(1, {})), new Response(null, { status: 202 }), json(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { message: "bad args" } })))).call("get_food_cart", {});
    await expect(noResult).rejects.toMatchObject({ kind: "tool", message: "bad args" });
  });

  it("falls back to fixtures, visibly, when signed out, rate limited or offline, but not on tool errors", async () => {
    const fail = (e: McpError) => ({ call: async () => { throw e; } });
    const a = await new FallbackMcpClient(fail(new McpError("auth", "x"))).call("search_restaurants", {});
    expect(a.source).toBe("mock"); expect(a.fallbackReason).toMatch(/Not signed in/);
    expect((await new FallbackMcpClient(fail(new McpError("rate_limited", "x", 429, 12))).call("get_addresses", {})).fallbackReason).toMatch(/rate limiting \(retry in 12s\)/);
    expect((await new FallbackMcpClient(fail(new McpError("network", "x"))).call("get_addresses", {})).fallbackReason).toMatch(/unreachable/);
    await expect(new FallbackMcpClient(fail(new McpError("tool", "bad"))).call("get_addresses", {})).rejects.toMatchObject({ kind: "tool" });
  });

  describe("minimum 10 s polling for track_food_order", () => {
    it("gate allows the first call, throttles within 10 s, allows again after", () => {
      const g = new PollGate(); expect(g.check("o", 0).allowed).toBe(true); g.record("o", { s: 1 }, 0);
      expect(g.check("o", MIN_POLL_MS - 1)).toEqual({ allowed: false, data: { s: 1 } }); expect(g.check("o", MIN_POLL_MS).allowed).toBe(true); expect(g.check("other", 1).allowed).toBe(true);
    });
    it("mock client returns the stale answer, marked throttled", async () => {
      let t = 1_000_000; const c = new MockMcpClient(undefined, () => t);
      expect((await c.call("track_food_order", { orderId: "poll-mock" })).throttled).toBeUndefined();
      t += 5_000; expect((await c.call("track_food_order", { orderId: "poll-mock" })).throttled).toBe(true);
      t += 6_000; expect((await c.call("track_food_order", { orderId: "poll-mock" })).throttled).toBeUndefined();
    });
    it("live client does not hit the network while throttled", async () => {
      let t = 5_000_000; const f = fetchSeq(...ok({ structuredContent: { status: "PICKED_UP" } }));
      const c = new HttpMcpClient("https://x", "t", f, () => t);
      await c.call("track_food_order", { orderId: "poll-live" }); expect(f).toHaveBeenCalledTimes(3);
      t += 3_000; const again = await c.call("track_food_order", { orderId: "poll-live" });
      expect(again).toMatchObject({ throttled: true, data: { status: "PICKED_UP" } }); expect(f).toHaveBeenCalledTimes(3);
    });
  });

  it("mock addresses carry no coordinates, matching the real tool's privacy behaviour", async () => {
    const r = await new MockMcpClient().call("get_addresses", {}); expect(JSON.stringify(r.data)).not.toMatch(/lat|lng|longitude|latitude/i);
  });
  it("mock throws a tool error for an unknown restaurant", async () => { await expect(new MockMcpClient().call("get_restaurant_menu", { restaurantId: "nope" })).rejects.toMatchObject({ kind: "tool" }); });

  describe("live data mapping", () => {
    it("normalises plausible shapes and ignores junk", () => {
      expect(normaliseRestaurants({ restaurants: [{ id: 5, name: "A", etaMins: 20 }, { name: "no id" }, { id: "x" }] })).toEqual([{ id: "5", name: "A", open: true, prepMins: 20, travelMins: 20, capacityPortions: 30 }]);
      expect(normaliseRestaurants(null)).toEqual([]); expect(normaliseRestaurants({ restaurants: "nope" })).toEqual([]);
    });
    it("loadRestaurants uses fixtures with a visible reason when live data doesn't match the expected shape", async () => {
      const weird = { call: async () => ({ source: "live" as const, data: { totally: "different" } }) };
      const r = await loadRestaurants(weird); expect(r.source).toBe("mock"); expect(r.fallbackReason).toMatch(/didn't match/); expect(r.restaurants.length).toBeGreaterThan(0);
    });
    it("loadRestaurants returns live restaurants when shapes line up", async () => {
      const live = { call: async (tool: string) => ({ source: "live" as const, data: tool === "search_restaurants" ? { restaurants: [{ id: "L1", name: "Live Place" }] } : { items: [{ id: "i1", name: "Thali", pricePaise: 10000, diet: "veg", category: "main" }, { id: "bad", name: "No price" }] } }) };
      const r = await loadRestaurants(live as never); expect(r.source).toBe("live"); expect(r.restaurants[0]!.menu).toHaveLength(1);
    });
  });
});
