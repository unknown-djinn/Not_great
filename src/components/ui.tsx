"use client";
import type { Alternative, CheckResult, Status } from "@/lib/types";

const STYLE: Record<Status, { label: string; icon: string; cls: string }> = {
  pass: { label: "Pass", icon: "✓", cls: "bg-[#E6F5EC] text-[#14663A] ring-[#B7E2C8]" },
  warn: { label: "Heads up", icon: "!", cls: "bg-[#FEF3C7] text-[#8A4B08] ring-[#F6D58A]" },
  block: { label: "Blocked", icon: "×", cls: "bg-[#FDECEA] text-[#A3281C] ring-[#F5BDB7]" },
};

export function StatusBadge({ status }: { status: Status }) {
  const s = STYLE[status];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}><span aria-hidden>{s.icon}</span>{s.label}</span>;
}

const TITLES = { permission: "Permission", time: "Time", money: "Money" } as const;
const SUB = { permission: "Who has to say yes", time: "Gate and cutoff", money: "Budget and caps" } as const;

function Alt({ a }: { a: Alternative }) {
  return (
    <li className="rounded-lg bg-slate2-50 px-3 py-2 text-sm">
      <span className="font-medium">{a.label}</span>
      {a.proposed && <span className="ml-2 rounded bg-swiggy-soft px-1.5 py-0.5 text-[11px] font-semibold text-swiggy-dark">Proposed, simulated</span>}
      {a.detail && <p className="mt-0.5 text-slate2-700">{a.detail}</p>}
    </li>
  );
}

export function CheckCard({ check }: { check: CheckResult }) {
  return (
    <section className="card p-4" aria-label={`${TITLES[check.check]} check`}>
      <div className="flex items-start justify-between gap-3">
        <div><h4 className="font-display text-base font-bold">{TITLES[check.check]}</h4><p className="text-xs text-slate2-500">{SUB[check.check]}</p></div>
        <StatusBadge status={check.status} />
      </div>
      <p className="mt-2 text-sm leading-relaxed">{check.reason}</p>
      {check.alternatives.length > 0 && <ul className="mt-3 space-y-2">{check.alternatives.map((a, i) => <Alt key={i} a={a} />)}</ul>}
      <details className="mt-3 text-xs text-slate2-500">
        <summary className="cursor-pointer select-none">Why we decided this</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate2-50 p-2 text-[11px] text-slate2-700">{JSON.stringify(check.diagnostics, null, 2)}</pre>
      </details>
    </section>
  );
}

/** The gate strip: prep + ride, handoff buffer, and what's left before the cutoff line. */
export function GateTimeline({ time }: { time: CheckResult }) {
  const d = time.diagnostics as { minsToCutoff?: number; slowestTotalMins?: number; handoffBufferMins?: number; marginMins?: number; cutoff?: string; hostelBlockId?: string };
  const toCut = d.minsToCutoff, total = d.slowestTotalMins, buf = d.handoffBufferMins, margin = d.marginMins;
  if (toCut === undefined || total === undefined || buf === undefined || margin === undefined) return null;
  if (toCut <= 0) return <p className="rounded-lg bg-[#FDECEA] px-3 py-2 text-sm text-[#A3281C]">The {d.cutoff} cutoff for this hostel block has passed for today.</p>;
  const span = Math.max(toCut, total + buf) * 1.08;
  const w = (m: number) => `${Math.max(0, (m / span) * 100)}%`;
  const over = margin < 0;
  return (
    <figure aria-label={`Timeline: ${total} min preparation and ride, ${buf} min handoff, ${over ? Math.abs(margin) + " min over" : margin + " min spare"} before the ${d.cutoff} cutoff`}>
      <div className="relative h-7 w-full overflow-hidden rounded-lg bg-slate2-100">
        <div className="absolute inset-y-0 left-0 flex" style={{ width: w(total + buf) }}>
          <div className="h-full bg-swiggy" style={{ width: `${(total / (total + buf)) * 100}%` }} title="Prep and ride to gate" />
          <div className="h-full bg-slate2-700" style={{ width: `${(buf / (total + buf)) * 100}%` }} title="Handoff buffer" />
        </div>
        {!over && <div className="absolute inset-y-0 bg-[#BFE5CD]" style={{ left: w(total + buf), width: w(margin) }} title="Spare time" />}
        <div className="absolute inset-y-0 w-0.5 bg-[#A3281C]" style={{ left: w(toCut) }} title="Cutoff" />
      </div>
      <figcaption className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate2-700">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-swiggy" />Prep and ride {total} min</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate2-700" />Handoff {buf} min</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#A3281C]" />Cutoff {d.cutoff}</span>
        <span className={over ? "font-semibold text-[#A3281C]" : "font-semibold text-[#14663A]"}>{over ? `${Math.abs(margin)} min too late` : `${margin} min spare`}</span>
      </figcaption>
    </figure>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <p role="alert" className="rounded-lg bg-[#FDECEA] px-3 py-2 text-sm text-[#A3281C]">{message}</p>;
}
