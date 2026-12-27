import "server-only";
import type { Paise } from "../money";
import type { ApprovalSubject } from "../rulebook/approval";
import type { RulebookResult } from "../rulebook";
import type { DietMix } from "../rulebook/planner";
import type { TimeLeg } from "../rulebook/time";
import type { MessMenu } from "../mess/schema";
import type { CartLine, Fees, Role } from "../types";

export interface Society { id: string; name: string; walletPaise: Paise; autoApproveBelowPaise: Paise }
export interface ReceiptPack {
  packId: string; simulated: true; generatedAt: string; eventName: string; headcount: number;
  byRestaurant: { restaurantId: string; lines: { name: string; qty: number; unitPaise: Paise }[] }[];
  fees: Fees; totalPaise: Paise; perHeadPaise: Paise; paidFrom: string; notes: string[];
}
export interface StoredEvent extends ApprovalSubject {
  id: string; societyId: string; name: string; createdAt: string;
  createdBy: { id: string; role: Role; label: string };
  brief: { headcount: number; dietMix: DietMix; totalCapPaise: Paise; perHeadCapPaise: Paise; hostelBlockId: string; targetArrivalMs?: number };
  /** Demo clock: simulated "now" minus real "now", so re-checks stay consistent with the scenario. */
  clockOffsetMs: number;
  lines: CartLine[]; fees: Fees; legs: TimeLeg[]; notes: string[];
  unfulfilled: { diet: string; portions: number }[];
  rulebook: RulebookResult;
  receipt?: ReceiptPack;
}

interface DB { societies: Map<string, Society>; events: Map<string, StoredEvent>; messMenus: Map<string, MessMenu> }
type G = typeof globalThis & { __mmDb?: DB };

/**
 * In-memory store. On Vercel, each serverless instance keeps its own copy and it resets on cold start.
 * That's fine for a demo; swap this module's functions for a database before real use.
 */
export function db(): DB {
  const g = globalThis as G;
  g.__mmDb ??= {
    societies: new Map([["soc-photo", { id: "soc-photo", name: "Photography Club", walletPaise: 1_000_000, autoApproveBelowPaise: 150_000 }]]),
    events: new Map(),
    messMenus: new Map(),
  };
  return g.__mmDb;
}
export const __resetDbForTests = () => { (globalThis as G).__mmDb = undefined; };
export const DEFAULT_SOCIETY_ID = "soc-photo";
