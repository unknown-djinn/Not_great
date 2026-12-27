import "server-only";
import { getConfig } from "../config";
import { FIXTURE_ADDRESSES, FIXTURE_ORDERS, FIXTURE_RESTAURANTS } from "./fixtures";
import type { RestaurantOption } from "../types";

/** Tools the app may call. `place_food_order` is deliberately absent: this app never places real orders. */
export const MCP_TOOLS = ["get_addresses", "search_restaurants", "get_restaurant_menu", "search_menu", "update_food_cart", "get_food_cart", "get_food_orders", "track_food_order"] as const;
export type McpTool = (typeof MCP_TOOLS)[number];
export const isMcpTool = (t: string): t is McpTool => (MCP_TOOLS as readonly string[]).includes(t);

export type McpErrorKind = "auth" | "rate_limited" | "network" | "protocol" | "tool";
export class McpError extends Error {
  constructor(public kind: McpErrorKind, message: string, public status?: number, public retryAfterSec?: number) { super(message); }
}
export interface McpResult { source: "live" | "mock"; data: unknown; fallbackReason?: string; throttled?: boolean }
export interface SwiggyMcpClient { call(tool: McpTool, args: Record<string, unknown>): Promise<McpResult> }

export const MIN_POLL_MS = 10_000;

/** Enforces the documented minimum 10 s gap between track_food_order calls; returns the last answer (marked stale) in between. */
export class PollGate {
  private last = new Map<string, { at: number; data: unknown }>();
  check(key: string, now: number): { allowed: true } | { allowed: false; data: unknown } {
    const l = this.last.get(key);
    if (l && now - l.at < MIN_POLL_MS) return { allowed: false, data: l.data };
    return { allowed: true };
  }
  record(key: string, data: unknown, now: number) {
    if (this.last.size > 500) this.last.clear();
    this.last.set(key, { at: now, data });
  }
}
const gate = new PollGate();

export class MockMcpClient implements SwiggyMcpClient {
  constructor(private reason?: string, private now: () => number = Date.now) {}
  async call(tool: McpTool, args: Record<string, unknown>): Promise<McpResult> {
    const wrap = (data: unknown, extra: Partial<McpResult> = {}): McpResult => ({ source: "mock", data, ...(this.reason ? { fallbackReason: this.reason } : {}), ...extra });
    switch (tool) {
      case "get_addresses": return wrap({ addresses: FIXTURE_ADDRESSES });
      case "search_restaurants": return wrap({ restaurants: FIXTURE_RESTAURANTS.map(({ menu: _m, ...r }) => r) });
      case "get_restaurant_menu": { const r = FIXTURE_RESTAURANTS.find((x) => x.id === args.restaurantId); if (!r) throw new McpError("tool", "Restaurant not found"); return wrap({ restaurant: r.name, open: r.open, items: r.menu }); }
      case "search_menu": { const q = String(args.query ?? "").toLowerCase().slice(0, 60); return wrap({ items: FIXTURE_RESTAURANTS.flatMap((r) => r.menu.filter((m) => m.name.toLowerCase().includes(q)).map((m) => ({ ...m, restaurantId: r.id }))) }); }
      case "update_food_cart": return wrap({ cart: { items: args.items ?? [], note: "Simulated cart. Nothing was sent to Swiggy." } });
      case "get_food_cart": return wrap({ cart: { items: [] } });
      case "get_food_orders": return wrap({ orders: FIXTURE_ORDERS });
      case "track_food_order": {
        const key = `mock:${String(args.orderId ?? "")}`;
        const now = this.now();
        const g = gate.check(key, now);
        if (!g.allowed) return wrap(g.data, { throttled: true });
        const data = { orderId: args.orderId, status: "OUT_FOR_DELIVERY", etaMins: 12 };
        gate.record(key, data, now);
        return wrap(data);
      }
    }
  }
}

type Fetch = typeof fetch;
const PROTOCOL = "2025-03-26";

/** Pull the JSON-RPC message with our id out of either a JSON body or a text/event-stream body. */
export function parseRpcBody(text: string, contentType: string, id: number): any {
  if (contentType.includes("text/event-stream")) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
      if (!data) continue;
      try { const m = JSON.parse(data); if (m && m.id === id) return m; } catch { /* keep scanning */ }
    }
    throw new McpError("protocol", "No matching response in the event stream.");
  }
  try { return JSON.parse(text); } catch { throw new McpError("protocol", "The MCP server returned something that isn't JSON."); }
}

export class HttpMcpClient implements SwiggyMcpClient {
  constructor(private url: string, private token: string, private f: Fetch = fetch, private now: () => number = Date.now) {}

  private async rpc(method: string, params: unknown, id: number | null, sessionId?: string): Promise<{ msg: any; sessionId?: string }> {
    let res: Response;
    try {
      res = await this.f(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.token}`, ...(sessionId ? { "mcp-session-id": sessionId } : {}) },
        body: JSON.stringify(id === null ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      });
    } catch { throw new McpError("network", "Couldn't reach the Swiggy MCP server."); }
    if (res.status === 401 || res.status === 403) throw new McpError("auth", "Swiggy MCP rejected the access token (expired or missing).", res.status);
    if (res.status === 429) throw new McpError("rate_limited", "Swiggy MCP is rate limiting this app.", 429, Number(res.headers.get("retry-after")) || 30);
    if (!res.ok) throw new McpError("network", `Swiggy MCP answered with HTTP ${res.status}.`, res.status);
    const sid = res.headers.get("mcp-session-id") ?? sessionId;
    if (id === null) return { msg: null, ...(sid ? { sessionId: sid } : {}) };
    const msg = parseRpcBody(await res.text(), res.headers.get("content-type") ?? "", id);
    return { msg, ...(sid ? { sessionId: sid } : {}) };
  }

  async call(tool: McpTool, args: Record<string, unknown>): Promise<McpResult> {
    if (tool === "track_food_order") {
      const g = gate.check(`live:${String(args.orderId ?? "")}`, this.now());
      if (!g.allowed) return { source: "live", data: g.data, throttled: true };
    }
    const init = await this.rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "plateb", version: "0.1.0" } }, 1);
    if (init.msg?.error) throw new McpError("protocol", "The MCP server refused to start a session.");
    await this.rpc("notifications/initialized", {}, null, init.sessionId);
    const out = await this.rpc("tools/call", { name: tool, arguments: args }, 2, init.sessionId);
    if (out.msg?.error) throw new McpError("tool", String(out.msg.error.message ?? "The tool call failed.").slice(0, 200));
    const result = out.msg?.result;
    if (!result) throw new McpError("protocol", "The tool response had no result.");
    if (result.isError) throw new McpError("tool", "The tool reported an error.");
    let data = result.structuredContent;
    if (data === undefined) {
      const text = Array.isArray(result.content) ? result.content.find((c: any) => c?.type === "text")?.text : undefined;
      if (typeof text !== "string") throw new McpError("protocol", "The tool response had neither structuredContent nor text.");
      try { data = JSON.parse(text); } catch { throw new McpError("protocol", "The tool's text output wasn't JSON."); }
    }
    if (tool === "track_food_order") gate.record(`live:${String(args.orderId ?? "")}`, data, this.now());
    return { source: "live", data };
  }
}

/** Live client with a visible fallback to fixtures when signed out, rate limited or offline. */
export class FallbackMcpClient implements SwiggyMcpClient {
  constructor(private live: SwiggyMcpClient) {}
  async call(tool: McpTool, args: Record<string, unknown>): Promise<McpResult> {
    try { return await this.live.call(tool, args); }
    catch (e) {
      if (e instanceof McpError && (e.kind === "auth" || e.kind === "network" || e.kind === "rate_limited")) {
        const why = e.kind === "auth" ? "Not signed in to Swiggy MCP" : e.kind === "rate_limited" ? `Swiggy MCP is rate limiting (retry in ${e.retryAfterSec ?? "a few"}s)` : "Swiggy MCP is unreachable";
        return new MockMcpClient(`${why}; showing simulated data.`).call(tool, args);
      }
      throw e;
    }
  }
}

export function getMcpClient(): SwiggyMcpClient {
  const c = getConfig();
  return c.mockMcp || !c.mcpToken ? new MockMcpClient() : new FallbackMcpClient(new HttpMcpClient(c.mcpUrl, c.mcpToken));
}

/**
 * Best-effort mapper from live responses to our RestaurantOption shape. The real field names must be confirmed
 * against Swiggy's tool reference; when nothing maps we return [] and the caller falls back to fixtures.
 */
export function normaliseRestaurants(raw: unknown): Omit<RestaurantOption, "menu">[] {
  const list = (raw as any)?.restaurants ?? (raw as any)?.data?.restaurants ?? (Array.isArray(raw) ? raw : []);
  if (!Array.isArray(list)) return [];
  return list.flatMap((r: any) => {
    const id = r?.id ?? r?.restaurantId; const name = r?.name;
    if (typeof id !== "string" && typeof id !== "number") return [];
    if (typeof name !== "string") return [];
    const eta = Number(r?.etaMins ?? r?.deliveryTimeMins ?? r?.travelMins ?? 25);
    return [{ id: String(id), name: name.slice(0, 80), open: r?.open !== false, prepMins: Number(r?.prepMins ?? 20), travelMins: Number.isFinite(eta) ? Math.max(1, Math.min(120, eta)) : 25, capacityPortions: Number(r?.capacityPortions ?? 30) }];
  });
}

/** Restaurants and menus for the planners: live (normalised) when possible, fixtures otherwise. */
export async function loadRestaurants(client: SwiggyMcpClient = getMcpClient()): Promise<{ source: "live" | "mock"; restaurants: RestaurantOption[]; fallbackReason?: string }> {
  const res = await client.call("search_restaurants", {});
  if (res.source === "mock") return { source: "mock", restaurants: FIXTURE_RESTAURANTS, ...(res.fallbackReason ? { fallbackReason: res.fallbackReason } : {}) };
  const base = normaliseRestaurants(res.data);
  if (base.length === 0) return { source: "mock", restaurants: FIXTURE_RESTAURANTS, fallbackReason: "Live restaurant data didn't match the expected shape; showing simulated data." };
  const withMenus: RestaurantOption[] = [];
  for (const r of base.slice(0, 8)) {
    const m = await client.call("get_restaurant_menu", { restaurantId: r.id });
    const items = (m.data as any)?.items;
    if (!Array.isArray(items)) continue;
    const menu = items.flatMap((i: any) => (typeof i?.id === "string" && typeof i?.name === "string" && Number.isInteger(i?.pricePaise) ? [{ id: i.id, name: String(i.name).slice(0, 80), pricePaise: i.pricePaise, diet: i.diet === "non-veg" || i.diet === "jain" ? i.diet : "veg", category: String(i.category ?? "main"), available: i.available !== false }] : []));
    if (menu.length) withMenus.push({ ...r, menu });
  }
  if (withMenus.length === 0) return { source: "mock", restaurants: FIXTURE_RESTAURANTS, fallbackReason: "Live menus didn't match the expected shape; showing simulated data." };
  return { source: "live", restaurants: withMenus };
}
