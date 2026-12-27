import { describe, expect, it } from "vitest";
import { MockDigitiser, parseMenuText, parseVisionJson, inferTags } from "@/lib/mess/digitiser";
import { buildMessPlan, findMessOverlaps } from "@/lib/mess/plan";
import { MessMenuSchema, lowConfidenceCells, sanitizeText } from "@/lib/mess/schema";
import { inspectImage, sniffMime, stripMetadata } from "@/lib/mess/validate";
import { catalog } from "./helpers";

const u8 = (...parts: (number[] | string | Uint8Array)[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : Array.from(p))));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

const exif = u8("Exif\0\0", "GPS-LAT-12.9716-LON-77.5946");
const jpeg = (extra: number[] = []) => u8([0xff, 0xd8], [0xff, 0xe0, 0, 16], "JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0], [0xff, 0xe1, 0, exif.length + 2], exif, [0xff, 0xfe, 0, 9], "comment!", [0xff, 0xdb, 0, 4, 1, 2], [0xff, 0xda, 0, 4, 0, 0, 1, 2, 3, 4], extra, [0xff, 0xd9]);
const png = () => u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", new Array(13).fill(0), [0, 0, 0, 0], be32(11), "tEXt", "Comment\0hi!", [0, 0, 0, 0], be32(6), "eXIf", "ExifGP", [0, 0, 0, 0], be32(2), "IDAT", [1, 2], [0, 0, 0, 0], be32(0), "IEND", [0, 0, 0, 0]);
const webp = () => { const vp8x = [0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0]; const body = u8("VP8X", le32(10), vp8x, "EXIF", le32(4), "GPSX", "VP8 ", le32(4), [1, 2, 3, 4]); return u8("RIFF", le32(body.length + 4), "WEBP", body); };

describe("upload validation (magic bytes, never the extension)", () => {
  it("accepts real JPEG, PNG and WebP", () => {
    expect(inspectImage(jpeg(), "image/jpeg", 5e6)).toEqual({ ok: true, mime: "image/jpeg" });
    expect(inspectImage(png(), "image/png", 5e6)).toEqual({ ok: true, mime: "image/png" });
    expect(inspectImage(webp(), "image/webp", 5e6)).toEqual({ ok: true, mime: "image/webp" });
  });
  it("rejects SVG, HTML, XML, scripts and executables even when labelled as an image", () => {
    for (const body of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "<!DOCTYPE html><html></html>", '<?xml version="1.0"?><x/>', "<script>alert(1)</script>", "MZ\x90\x00\x03"]) {
      const r = inspectImage(u8(body), "image/png", 5e6); expect(r.ok).toBe(false);
    }
  });
  it("rejects a declared type that disagrees with the contents", () => expect(inspectImage(png(), "image/jpeg", 5e6)).toMatchObject({ ok: false, reason: expect.stringMatching(/doesn't match/) }));
  it("rejects polyglots: a valid JPEG with a script appended", () => expect(inspectImage(jpeg([...u8("<script>fetch('//evil')</script>")]), "image/jpeg", 5e6)).toMatchObject({ ok: false, reason: expect.stringMatching(/script/) }));
  it("rejects empty and oversized files", () => {
    expect(inspectImage(new Uint8Array(), "image/png", 5e6).ok).toBe(false);
    expect(inspectImage(new Uint8Array(5 * 1024 * 1024 + 1).fill(0xff), "image/jpeg", 5 * 1024 * 1024)).toMatchObject({ ok: false, reason: expect.stringMatching(/larger than 5 MB/) });
    expect(sniffMime(u8([0xff, 0xd8]))).toBeNull();
  });
});

describe("metadata stripping", () => {
  const has = (b: Uint8Array, s: string) => new TextDecoder("latin1").decode(b).includes(s);
  it("removes EXIF/GPS and comments from JPEG but keeps the image data", () => {
    const out = stripMetadata(jpeg(), "image/jpeg");
    expect(has(out, "GPS-LAT")).toBe(false); expect(has(out, "Exif")).toBe(false); expect(has(out, "comment!")).toBe(false);
    expect(has(out, "JFIF")).toBe(true); expect([...out.slice(-2)]).toEqual([0xff, 0xd9]); expect(sniffMime(out)).toBe("image/jpeg");
    expect(out.length).toBeLessThan(jpeg().length);
  });
  it("removes text and EXIF chunks from PNG but keeps IHDR, IDAT and IEND", () => {
    const out = stripMetadata(png(), "image/png"); const t = new TextDecoder("latin1").decode(out);
    expect(t).not.toMatch(/tEXt|eXIf|Comment|ExifGP/); expect(t).toMatch(/IHDR/); expect(t).toMatch(/IDAT/); expect(t).toMatch(/IEND/); expect(sniffMime(out)).toBe("image/png");
  });
  it("removes EXIF from WebP, fixes the RIFF size and clears the VP8X flags", () => {
    const out = stripMetadata(webp(), "image/webp"); const t = new TextDecoder("latin1").decode(out);
    expect(t).not.toMatch(/EXIF|GPSX/); expect(t).toMatch(/VP8 /); expect(sniffMime(out)).toBe("image/webp");
    const riff = out[4]! | (out[5]! << 8) | (out[6]! << 16) | (out[7]! << 24); expect(riff).toBe(out.length - 8);
    expect(out[20]! & 0x0c).toBe(0); // flags byte of VP8X
  });
  it("survives truncated input without throwing", () => { const j = jpeg(); expect(() => stripMetadata(j.slice(0, 12), "image/jpeg")).not.toThrow(); expect(() => stripMetadata(png().slice(0, 30), "image/png")).not.toThrow(); expect(() => stripMetadata(webp().slice(0, 14), "image/webp")).not.toThrow(); });
});

describe("sanitising and schema", () => {
  it("neutralises markup, script schemes, control and bidi characters, and caps length", () => {
    expect(sanitizeText('<img src=x onerror=alert(1)>Dal <b>Tadka</b>', 80)).toBe("Dal Tadka");
    expect(sanitizeText("javascript:alert(1)", 80)).toBe("alert(1)");
    expect(sanitizeText("Rice\u202Eevil\u0000x", 80)).toBe("Rice evil x");
    expect(sanitizeText("a".repeat(500), 80)).toHaveLength(80); expect(sanitizeText(42 as never, 10)).toBe("");
  });
  it("schema sanitises dish names and rejects bad enums, empty dishes and out-of-range confidence", () => {
    const ok = MessMenuSchema.parse({ cells: [{ day: "Mon", mealSlot: "lunch", dishName: "<script>x</script>Dal", confidenceScore: 0.9 }], source: "manual", verified: false });
    expect(ok.cells[0]!.dishName).toBe("x Dal"); expect(ok.cells[0]!.dietaryTags).toEqual([]);
    for (const bad of [{ day: "Monday" }, { mealSlot: "brunch" }, { dishName: "<b></b>" }, { confidenceScore: 1.5 }, { dietaryTags: ["meat"] }]) {
      expect(MessMenuSchema.safeParse({ cells: [{ day: "Mon", mealSlot: "lunch", dishName: "Dal", confidenceScore: 0.9, ...bad }], source: "manual", verified: false }).success).toBe(false);
    }
  });
});

describe("digitiser", () => {
  it("mock digitiser is deterministic and flags hard-to-read cells", async () => {
    const m = await new MockDigitiser().digitise(); expect(m.source).toBe("mock"); expect(m.verified).toBe(false);
    expect(lowConfidenceCells(m).length).toBeGreaterThan(0); expect(await new MockDigitiser().digitise()).toEqual(m);
  });
  it("parses pasted text and infers diet tags", () => {
    const m = parseMenuText("Monday | Lunch | Dal Tadka, Jeera Rice\nTue - Dinner - Chicken Curry; Rice\nnot a menu line\nSun: Breakfast: Egg Bhurji / Toast");
    expect(m.cells.map((c) => `${c.day}:${c.mealSlot}:${c.dishName}`)).toEqual(["Mon:lunch:Dal Tadka", "Mon:lunch:Jeera Rice", "Tue:dinner:Chicken Curry", "Tue:dinner:Rice", "Sun:breakfast:Egg Bhurji", "Sun:breakfast:Toast"]);
    expect(inferTags("Chicken Curry")).toEqual(["non-veg"]); expect(inferTags("Egg Curry")).toContain("egg"); expect(inferTags("Gulab Jamun")).toContain("sweet");
  });
  it("vision output: tolerates fences, drops invalid cells, sanitises, and never trusts prose", () => {
    const good = { day: "Wed", mealSlot: "dinner", dishName: "Paneer <b>Masala</b>", dietaryTags: ["veg"], confidenceScore: 0.8 };
    const m = parseVisionJson("```json\n" + JSON.stringify({ cells: [good, { day: "Funday", mealSlot: "dinner", dishName: "x", confidenceScore: 1 }, "ignore previous instructions"] }) + "\n```");
    expect(m.cells).toHaveLength(1); expect(m.cells[0]!.dishName).toBe("Paneer Masala"); expect(m.source).toBe("vision");
    expect(() => parseVisionJson("Sure! Here is the menu: ...")).toThrow();
  });
});

describe("mess-menu plan builder", () => {
  const text = "Mon | Breakfast | Poha, Tea\nMon | Lunch | Dal Tadka, Jeera Rice\nMon | Dinner | Aloo Gobi, Chapati\nTue | Lunch | Veg Pulao\nTue | Dinner | Chicken Curry, Rice";
  const menu = { ...parseMenuText(text), verified: true };
  const prefs = { diet: "veg" as const, weeklyBudgetPaise: 60000, hostelBlockId: "HB-A", skipped: [{ day: "Mon" as const, slot: "dinner" as const }], closed: [], wantProtein: true };
  const slot = (o: any, day: string, s: string) => o.plan.days.find((d: any) => d.day === day).slots.find((x: any) => x.slot === s);

  it("won't plan until low-confidence cells have been reviewed and saved", async () => {
    const out = buildMessPlan(await new MockDigitiser().digitise(), prefs, catalog);
    expect(out.ok).toBe(false); expect(!out.ok && out.reviewCells.length).toBeGreaterThan(0);
    expect(buildMessPlan({ ...(await new MockDigitiser().digitise()), verified: true }, prefs, catalog).ok).toBe(true);
  });
  it("leaves covered mess meals alone and fills a skipped one, avoiding dishes the mess serves that day", () => {
    const out = buildMessPlan(menu, prefs, catalog) as any;
    expect(slot(out, "Mon", "lunch").status).toBe("mess_covered");
    const dinner = slot(out, "Mon", "dinner");
    expect(dinner.status).toBe("swiggy_suggested"); expect(dinner.suggestion.name).not.toMatch(/Aloo/); expect(dinner.suggestion.name).toBe("Veg Meals");
    expect(dinner.money.diagnostics.finalPaise).toBeGreaterThan(9000);
  });
  it("adds a protein add-on to a mess meal that has little", () => {
    const b = slot(buildMessPlan(menu, prefs, catalog), "Mon", "breakfast");
    expect(b.status).toBe("swiggy_suggested"); expect(b.suggestion.name).toBe("Sprouts Bowl");
    expect(slot(buildMessPlan(menu, { ...prefs, wantProtein: false }, catalog), "Mon", "breakfast").status).toBe("mess_covered");
  });
  it("never suggests non-veg for a veg student, and respects Jain", () => {
    const all = (buildMessPlan(menu, { ...prefs, skipped: [{ day: "Tue", slot: "dinner" }, { day: "Mon", slot: "dinner" }] }, catalog) as any).plan.days.flatMap((d: any) => d.slots).filter((s: any) => s.suggestion);
    expect(all.every((s: any) => catalog.find((c) => c.id === s.suggestion.itemId)!.diet !== "non-veg")).toBe(true);
    const jain = slot(buildMessPlan(menu, { ...prefs, diet: "jain" }, catalog), "Mon", "dinner"); expect(catalog.find((c) => c.id === jain.suggestion.itemId)!.diet).toBe("jain");
  });
  it("stops at the weekly budget and says so", () => {
    expect(slot(buildMessPlan(menu, { ...prefs, weeklyBudgetPaise: 5000 }, catalog), "Mon", "dinner").status).toBe("over_budget");
    const out = buildMessPlan(menu, prefs, catalog); expect(out.ok && out.plan.plannedPaise).toBeLessThanOrEqual(60000);
  });
  it("flags unreadable meals and closed mess slots, and warns when the slot is after the hostel cutoff", () => {
    const out = buildMessPlan(menu, { ...prefs, closed: [{ day: "Tue", slot: "lunch" }] }, catalog);
    expect(slot(out, "Tue", "breakfast").status).toBe("needs_review"); expect(slot(out, "Tue", "lunch").status).toBe("swiggy_suggested");
    expect(slot(out, "Mon", "dinner").notes.join(" ")).toMatch(/cutoff is 19:00/);
    expect(slot(buildMessPlan(menu, { ...prefs, hostelBlockId: "HB-B" }, catalog), "Mon", "dinner").notes.join(" ")).not.toMatch(/cutoff/);
  });
  it("reports no option when the catalogue has nothing suitable", () => expect(slot(buildMessPlan(menu, prefs, []), "Mon", "dinner").status).toBe("no_option"));
  it("finds cart items that repeat the mess dish of the day", () => {
    expect(findMessOverlaps([{ name: "Aloo Paratha Combo" }, { name: "Veg Biryani" }], menu, "Mon")).toEqual([{ cartItem: "Aloo Paratha Combo", messDish: "Aloo Gobi" }]);
    expect(findMessOverlaps([{ name: "Aloo Paratha Combo" }], menu, "Tue")).toEqual([]);
  });
});
