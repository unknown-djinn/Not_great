import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";

const bool = (d: boolean) => z.enum(["true", "false"]).optional().transform((v) => (v === undefined ? d : v === "true"));
const MAX_HARD = 5 * 1024 * 1024;

const schema = z.object({
  APP_MODE: z.enum(["demo", "live"]).default("demo"),
  SESSION_SECRET: z.string().optional(),
  DEMO_LOGIN: bool(true),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
  MOCK_MCP: bool(true),
  SWIGGY_MCP_URL: z.string().url().default("https://mcp.swiggy.com/food"),
  SWIGGY_MCP_ACCESS_TOKEN: z.string().optional(),
  MOCK_OCR: bool(true),
  ANTHROPIC_API_KEY: z.string().optional(),
  MESS_VISION_MODEL: z.string().default("claude-sonnet-5-5"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(MAX_HARD),
});

export interface AppConfig {
  appMode: "demo" | "live";
  sessionSecret: string;
  demoLogin: boolean;
  sessionTtlSeconds: number;
  mockMcp: boolean;
  mcpUrl: string;
  mcpToken?: string;
  mockOcr: boolean;
  anthropicKey?: string;
  visionModel: string;
  maxUploadBytes: number;
  isProd: boolean;
}

let cached: AppConfig | undefined;
let ephemeralSecret: string | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = schema.parse(env);
  const isProd = env.NODE_ENV === "production";
  let secret = e.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    // Live deployments must set a real secret. Demo mode gets a random per-process one (sessions reset on restart).
    if (e.APP_MODE === "live" || isProd && env.VERCEL_ENV === "production") throw new Error("SESSION_SECRET must be set (32+ characters) in live mode.");
    ephemeralSecret ??= randomBytes(32).toString("base64url");
    secret = ephemeralSecret;
  }
  return {
    appMode: e.APP_MODE,
    sessionSecret: secret,
    demoLogin: e.DEMO_LOGIN,
    sessionTtlSeconds: e.SESSION_TTL_MINUTES * 60,
    mockMcp: e.MOCK_MCP || !e.SWIGGY_MCP_ACCESS_TOKEN,
    mcpUrl: e.SWIGGY_MCP_URL,
    ...(e.SWIGGY_MCP_ACCESS_TOKEN ? { mcpToken: e.SWIGGY_MCP_ACCESS_TOKEN } : {}),
    mockOcr: e.MOCK_OCR || !e.ANTHROPIC_API_KEY,
    ...(e.ANTHROPIC_API_KEY ? { anthropicKey: e.ANTHROPIC_API_KEY } : {}),
    visionModel: e.MESS_VISION_MODEL,
    maxUploadBytes: Math.min(e.MAX_UPLOAD_BYTES, MAX_HARD),
    isProd,
  };
}

export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
export const __resetConfigForTests = () => { cached = undefined; };
