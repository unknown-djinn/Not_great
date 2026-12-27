import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CheckCard, GateTimeline, StatusBadge } from "@/components/ui";
import type { CheckResult } from "@/lib/types";

const check = (over: Partial<CheckResult> = {}): CheckResult => ({ check: "time", status: "warn", reason: "Tight: only 3 min to spare.", diagnostics: { minsToCutoff: 40, slowestTotalMins: 27, handoffBufferMins: 10, marginMins: 3, cutoff: "19:00" }, alternatives: [{ kind: "mocked_recovery", label: "Automatic credit (proposed)", proposed: true }], ...over });

describe("UI building blocks", () => {
  it("status badges use words and symbols, never colour alone", () => {
    render(<><StatusBadge status="pass" /><StatusBadge status="warn" /><StatusBadge status="block" /></>);
    for (const t of ["Pass", "Heads up", "Blocked"]) expect(screen.getByText(t)).toBeInTheDocument();
  });
  it("a check card shows the plain-English reason and labels proposed features as simulated", () => {
    render(<CheckCard check={check()} />);
    expect(screen.getByText(/Tight: only 3 min/)).toBeInTheDocument(); expect(screen.getByText(/Proposed, simulated/)).toBeInTheDocument(); expect(screen.getByText("Time")).toBeInTheDocument();
  });
  it("escapes markup in server text instead of rendering it", () => {
    const { container } = render(<CheckCard check={check({ reason: '<img src=x onerror="alert(1)">Dal', alternatives: [] })} />);
    expect(container.querySelector("img")).toBeNull(); expect(container.textContent).toContain("<img src=x");
  });
  it("the gate timeline describes margin in text and says when the cutoff has passed", () => {
    const { rerender } = render(<GateTimeline time={check()} />);
    expect(screen.getByRole("figure")).toHaveAccessibleName(/3 min spare before the 19:00 cutoff/);
    rerender(<GateTimeline time={check({ diagnostics: { minsToCutoff: 40, slowestTotalMins: 45, handoffBufferMins: 10, marginMins: -15, cutoff: "19:00" } })} />);
    expect(screen.getByText(/15 min too late/)).toBeInTheDocument();
    rerender(<GateTimeline time={check({ diagnostics: { minsToCutoff: -5, slowestTotalMins: 1, handoffBufferMins: 1, marginMins: -9, cutoff: "19:00" } })} />);
    expect(screen.getByText(/has passed for today/)).toBeInTheDocument();
  });
});
