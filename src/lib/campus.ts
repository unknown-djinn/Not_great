import type { CampusProfile } from "./types";

/**
 * Demo campus profile. Cutoffs are keyed by hostel BLOCK, never by gender:
 * the app does not ask for, store or infer gender anywhere.
 * Replace the values with your campus's real gate and cutoffs.
 */
export const CAMPUS: CampusProfile = {
  id: "demo-campus",
  name: "Demo Campus",
  utcOffsetMinutes: 330, // IST
  gates: [{ id: "gate-main", name: "Main gate (delivery apps stop here)" }],
  hostelBlocks: [
    { id: "HB-A", name: "Hostel Block A", cutoff: "19:00", gateId: "gate-main" },
    { id: "HB-B", name: "Hostel Block B", cutoff: "21:00", gateId: "gate-main" },
  ],
};

export const getHostelBlock = (id: string) => CAMPUS.hostelBlocks.find((b) => b.id === id);

/** Planning assumptions. These are NOT Swiggy's real fees; they exist so the demo can show a "true final price". */
export const FEE_ASSUMPTIONS = {
  taxPercent: 5,
  packagingPerPortionPaise: 500,
  deliveryPerRestaurantPaise: 3500,
  platformPerRestaurantPaise: 600,
  handoffBufferMins: 10,
  bulkHandoffBufferMins: 20,
  bulkPrepMinsPer25Portions: 10,
  warnMarginMins: 10,
};
