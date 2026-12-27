import type { Paise } from "./money";

export type Status = "pass" | "warn" | "block";
export type CheckName = "permission" | "time" | "money";
export type Role = "member" | "treasurer" | "approver";
export type Diet = "veg" | "non-veg" | "jain";

export interface Alternative {
  kind: "earlier_slot" | "faster_restaurant" | "next_day_slot" | "pickup" | "cheaper_swap" | "request_approval" | "top_up_wallet" | "mocked_recovery";
  label: string;
  detail?: string;
  /** True when the alternative is a proposal, not something Swiggy offers today. */
  proposed?: boolean;
}

export interface CheckResult {
  check: CheckName;
  status: Status;
  reason: string;
  diagnostics: Record<string, unknown>;
  alternatives: Alternative[];
}

export interface MenuItem {
  id: string;
  name: string;
  pricePaise: Paise;
  diet: Diet;
  category: string;
  available: boolean;
  tags?: string[];
}

export interface RestaurantOption {
  id: string;
  name: string;
  open: boolean;
  /** Base preparation time for a normal order. */
  prepMins: number;
  /** Rider travel time to the campus gate. */
  travelMins: number;
  /** Max portions the kitchen can take for one order. */
  capacityPortions: number;
  menu: MenuItem[];
}

export interface CartLine {
  lineId: string;
  restaurantId: string;
  itemId: string;
  name: string;
  diet: Diet;
  category: string;
  unitPaise: Paise;
  qty: number;
}

export interface Fees {
  taxesPaise: Paise;
  packagingPaise: Paise;
  deliveryPaise: Paise;
  platformPaise: Paise;
}

export interface HostelBlock { id: string; name: string; cutoff: string; gateId: string }
export interface Gate { id: string; name: string }
export interface CampusProfile {
  id: string;
  name: string;
  utcOffsetMinutes: number;
  gates: Gate[];
  hostelBlocks: HostelBlock[];
}
