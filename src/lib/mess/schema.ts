import { z } from "zod";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const SLOTS = ["breakfast", "lunch", "snacks", "dinner"] as const;
export const TAGS = ["veg", "non-veg", "egg", "jain", "sweet", "spicy"] as const;
export type Day = (typeof DAYS)[number];
export type Slot = (typeof SLOTS)[number];

/** Strip markup and script-ish content from free text. React escapes on render too; this is the second layer. */
export function sanitizeText(input: unknown, max: number): string {
  const s = typeof input === "string" ? input : "";
  return s
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ") // control and bidi characters
    .replace(/<[^>]*>?/g, " ")
    .replace(/[<>`]/g, "")
    .replace(/\b(?:javascript|data|vbscript)\s*:/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const clean = (max: number) => z.string().max(max * 4).transform((s) => sanitizeText(s, max));

export const MessCellSchema = z.object({
  day: z.enum(DAYS),
  mealSlot: z.enum(SLOTS),
  dishName: clean(80).refine((s) => s.length > 0, "dish name is empty"),
  dietaryTags: z.array(z.enum(TAGS)).max(4).default([]),
  confidenceScore: z.number().min(0).max(1),
  notes: clean(160).optional(),
});
export type MessCell = z.infer<typeof MessCellSchema>;

export const MessMenuSchema = z.object({
  cells: z.array(MessCellSchema).max(400),
  source: z.enum(["vision", "mock", "text", "manual"]),
  verified: z.boolean(),
});
export type MessMenu = z.infer<typeof MessMenuSchema>;

export const LOW_CONFIDENCE = 0.6;
export const lowConfidenceCells = (m: MessMenu) => m.cells.filter((c) => c.confidenceScore < LOW_CONFIDENCE);
