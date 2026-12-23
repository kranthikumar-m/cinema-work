import { ChevronDown, ExternalLink } from "lucide-react";
import { DailyBars } from "@/components/box-office/DailyBars";
import { VerdictBadge } from "@/components/box-office/VerdictBadge";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { cn, formatDate } from "@/lib/utils";
import { formatCrore, type FilmReport } from "@/services/box-office";
import type { AreaSplit } from "@/services/t2blive";

const MAX_DAY_BARS = 14;

const AREAS: { key: Exclude<keyof AreaSplit, "basis">; label: string }[] = [
  { key: "nizam", label: "Nizam" },
  { key: "ceeded", label: "Ceeded" },
  { key: "andhra", label: "Andhra" },
  { key: "restOfIndia", label: "Rest of India" },
  { key: "overseas", label: "Overseas" },
  { key: "elsewhere", label: "Everywhere else" },
];

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--color-muted-strong)]">{label}</dt>
      <dd className="mt-0.5 font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
        {value}
      </dd>
    </div>
  );
}

function AreaBars({ areas }: { areas: AreaSplit }) {
  const rows = AREAS.map(({ key, label }) => ({ label, amount: areas[key] })).filter(
    (row) => row.amount > 0
  );
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const highest = Math.max(...rows.map((row) => row.amount));
  return (
    <div className="min-w-0">
      <h3 className="mb-2.5 text-xs text-[var(--color-muted-strong)]">
        {areas.basis === "share" ? "Share by area" : "Gross by area"}
      </h3>
      <ul className="space-y-2">
        {rows.map(({ label, amount }) => (
          <li
            key={label}
            className="grid grid-cols-[92px_minmax(0,1fr)_64px_36px] items-center gap-2 text-xs"
          >
            <span className="truncate text-[var(--color-muted-strong)]">{label}</span>
            <span aria-hidden="true" className="h-2">
              <span
                className="block h-full rounded-r-[4px] bg-[var(--color-accent)]"
                style={{ width: `${Math.max(1.5, (amount / highest) * 100)}%` }}
              />
            </span>
            <span className="text-right tabular-nums text-[var(--color-text)]">
              {formatCrore(amount)}
            </span>
            <span className="text-right tabular-nums text-[var(--color-muted)]">
              {Math.round((amount / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DayTable({ dailyGross }: { dailyGross: number[] }) {
  return (
    <ol className="mt-3 grid grid-cols-2 gap-x-6 text-xs sm:grid-cols-3 lg:grid-cols-5">
      {dailyGross.map((gross, index) => {
        const before = dailyGross[index - 1];
        const change = before ? Math.round((gross / before - 1) * 100) : null;
        return (
          <li
            key={index}
            className="flex items-baseline gap-2 border-b border-[rgba(255,255,255,0.05)] py-1.5"
          >
            <span className="text-[var(--color-muted-strong)]">Day {index + 1}</span>
            <span className="ml-auto tabular-nums text-[var(--color-text)]">
              {formatCrore(gross)}
            </span>
            <span
              className={cn(
                "w-11 text-right tabular-nums",
                !change
                  ? "text-[var(--color-muted)]"
                  : change > 0
                    ? "text-[#8fd6ac]"
                    : "text-[#f0a8a0]"
              )}
            >
              {change === null ? "" : `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}%`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A film's box office at a glance, credited to T2BLive. */
export function BoxOfficePanel({ report }: { report: FilmReport }) {
  const { recovery, verdict, areas } = report;
  const days = report.dailyGross.slice(0, MAX_DAY_BARS);
  const hasDays = days.length >= 3;

  return (
    <section id="box-office" className="mt-12 scroll-mt-[112px] lg:scroll-mt-6">
      <SectionHeader title="Box Office" href="/box-office" />
      <div className="rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5">
        <div
          className={cn(
            "grid gap-7 lg:gap-10",
            hasDays && areas && "lg:grid-cols-[1.1fr_1fr_1.1fr]",
            hasDays !== Boolean(areas) && "lg:grid-cols-2"
          )}
        >
          <div>
            <p className="text-xs text-[var(--color-muted-strong)]">
              Worldwide gross{report.days ? ` in ${report.days} days` : ""}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-[family-name:var(--font-heading)] text-3xl font-bold text-[var(--color-accent-strong)]">
                {formatCrore(report.worldwideGross)}
              </span>
              {verdict ? <VerdictBadge verdict={verdict} className="px-2 text-xs" /> : null}
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <Stat label="Share" value={formatCrore(report.worldwideShare)} />
              {report.breakEven ? (
                <Stat label="Break-even" value={formatCrore(report.breakEven)} />
              ) : null}
              {report.teluguStatesGross ? (
                <Stat label="AP & TG gross" value={formatCrore(report.teluguStatesGross)} />
              ) : null}
            </dl>
            {recovery !== null ? (
              <div className="mt-4">
                <div
                  aria-hidden="true"
                  className="h-1.5 overflow-hidden rounded-full bg-[rgba(194,154,98,0.18)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--color-accent)]"
                    style={{ width: `${Math.min(100, recovery)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-[var(--color-muted-strong)]">
                  {recovery >= 100
                    ? `Broke even: earned ${recovery}% of its target`
                    : `Reached ${recovery}% of its break-even target`}
                </p>
              </div>
            ) : null}
          </div>

          {hasDays ? (
            <div className="flex min-w-0 flex-col">
              <h3 className="mb-2.5 text-xs text-[var(--color-muted-strong)]">
                Worldwide gross by day
              </h3>
              <DailyBars dailyGross={days} withTooltips className="h-24 lg:h-auto lg:min-h-24 lg:flex-1" />
              <div className="mt-1.5 flex justify-between border-t border-[rgba(255,255,255,0.08)] pt-1.5 text-[11px] text-[var(--color-muted)]">
                <span>Day 1: {formatCrore(days[0])}</span>
                <span>
                  Day {days.length}: {formatCrore(days[days.length - 1])}
                </span>
              </div>
            </div>
          ) : null}

          {areas ? <AreaBars areas={areas} /> : null}
        </div>

        {hasDays ? (
          <details className="group mt-5 border-t border-[rgba(255,255,255,0.06)] pt-3">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)] [&::-webkit-details-marker]:hidden">
              Day-by-day figures
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <DayTable dailyGross={report.dailyGross} />
          </details>
        ) : null}

        <p
          className={cn(
            "text-[11px] text-[var(--color-muted)]",
            hasDays ? "mt-3" : "mt-5 border-t border-[rgba(255,255,255,0.06)] pt-3"
          )}
        >
          {report.days ? "" : "Final figures. "}
          Estimates by{" "}
          <a
            href={report.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[var(--color-accent)] hover:underline"
          >
            T2BLive
            <ExternalLink className="h-3 w-3" />
          </a>
          , {formatDate(report.reportedOn)}. Share is what distributors keep.
        </p>
      </div>
    </section>
  );
}
