import { ExternalLink } from "lucide-react";
import type { SacnicDay, SacnicDetails } from "@/services/sacnic";
import type { Area, AreaSplit } from "@/services/t2blive";

export const AREAS: { key: Area; label: string }[] = [
  { key: "nizam", label: "Nizam" },
  { key: "ceeded", label: "Ceeded" },
  { key: "andhra", label: "Andhra" },
  { key: "restOfIndia", label: "Rest of India" },
  { key: "overseas", label: "Overseas" },
  { key: "elsewhere", label: "Everywhere else" },
];

export function areaTotal(areas: AreaSplit): number {
  return AREAS.reduce((sum, { key }) => sum + areas[key], 0);
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--color-muted-strong)]">{label}</dt>
      <dd className="mt-0.5 font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
        {value}
      </dd>
    </div>
  );
}

export function SourceLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-[var(--color-accent)] hover:underline"
    >
      {children}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

export function Change({ from, to }: { from: number | undefined; to: number }) {
  if (!from) return null;
  const change = Math.round((to / from - 1) * 100);
  if (change === 0) return <span className="text-[var(--color-muted)]">0%</span>;
  return (
    <span className={change > 0 ? "text-[#8fd6ac]" : "text-[#f0a8a0]"}>
      {change > 0 ? "+" : "−"}
      {Math.abs(change)}%
    </span>
  );
}

export function RecoveryBar({ recovery }: { recovery: number }) {
  return (
    <div
      aria-hidden="true"
      className="h-1.5 overflow-hidden rounded-full bg-[rgba(194,154,98,0.18)]"
    >
      <div
        className="h-full rounded-full bg-[var(--color-accent)]"
        style={{ width: `${Math.min(100, recovery)}%` }}
      />
    </div>
  );
}

/** Sacnic's days from day 1 up to the first gap. */
export function consecutiveDays(details: SacnicDetails | null): SacnicDay[] {
  const days = details?.days ?? [];
  const gap = days.findIndex((item, index) => item.day !== index + 1);
  return gap === -1 ? days : days.slice(0, gap);
}
