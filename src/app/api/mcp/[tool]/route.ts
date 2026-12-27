import { getMcpClient, isMcpTool, McpError } from "@/lib/mcp/client";
import { McpBody } from "@/lib/schemas";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
export const dynamic = "force-dynamic";

// Read-style Swiggy MCP tools only. Ordering (place_food_order) is not reachable from this app.
export const POST = (req: Request, { params }: { params: Promise<{ tool: string }> }) => handle(req, { name: "mcp.call", rate: { limit: 20, windowMs: 60_000 }, body: McpBody, maxBodyBytes: 6 * 1024 }, async ({ body }) => {
  const { tool } = await params;
  if (!isMcpTool(tool)) throw new HttpError(403, "tool_not_allowed", "That tool isn't available from this app.");
  try { return { ...(await getMcpClient().call(tool, body.args)) }; }
  catch (e) {
    if (e instanceof McpError) {
      const status = e.kind === "auth" ? 401 : e.kind === "rate_limited" ? 429 : e.kind === "tool" ? 422 : 502;
      throw new HttpError(status, `mcp_${e.kind}`, e.message, e.retryAfterSec ? { retryAfterSec: e.retryAfterSec } : undefined);
    }
    throw e;
  }
});
