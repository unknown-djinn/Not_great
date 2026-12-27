import { FIXTURE_RESTAURANTS } from "@/lib/mcp/fixtures";
import type { CartLine, Fees } from "@/lib/types";

/** Campus-local (IST) clock on a fixed day, as UTC ms. */
export const ist = (h: number, m = 0) => Date.UTC(2026, 11, 14, h, m) - 330 * 60_000;
export const catalog = FIXTURE_RESTAURANTS.flatMap((r) => r.menu.map((m) => ({ ...m, restaurantId: r.id })));
export const line = (over: Partial<CartLine> = {}): CartLine => ({ lineId: "l1", restaurantId: "r-tiffin", itemId: "tt-meals", name: "Veg Meals", diet: "veg", category: "main", unitPaise: 9000, qty: 1, ...over });
export const fees = (over: Partial<Fees> = {}): Fees => ({ taxesPaise: 450, packagingPaise: 500, deliveryPaise: 3500, platformPaise: 600, ...over });
