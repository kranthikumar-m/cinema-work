import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { cn, formatDate } from "@/lib/utils";
import { formatCrore, type FilmReport } from "@/services/box-office";

const MAX_DAY_BARS = 14;

const GOOD = /hit|blockbuster/i;
const BAD = /flop|disaster/i;

export function verdictClass(verdict: string): string {
  if (BAD.test(verdict)) return "border-[#8a4a45] text-[#f0a8a0]";
  if (GOOD.test(verdict)) return "border-[#3f7d59] text-[#8fd6ac]";
  return "border-[var(--color-border)] text-[var(--color-muted-strong)]";
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-[var(--color-muted-strong)]">{label}</dt>
      <dd className="mt-0.5 font-[family-name:var(--font-heading)] text-lg font-bold tabular-nums text-[var(--color-text)] sm:text-xl">
        {value}
      </dd>
      {note ? <dd className="text-[11px] text-[var(--color-muted)]">{note}</dd> : null}
    </div>
  );
}

function DailyBars({ dailyGross }: { dailyGross: number[] }) {
  const days = dailyGross.slice(0, MAX_DAY_BARS);
  const highest = Math.max(...days);
  return (
    <div className="min-w-0">
      <p className="mb-2 text-[11px] text-[var(--color-muted-strong)]">
        Worldwide gross by day, first {days.length} days
      </p>
      <ol className="flex h-16 items-end gap-1">
        {days.map((gross, index) => (
          <li
            key={index}
            title={`Day ${index + 1}: ${formatCrore(gross)}`}
            className="flex h-full flex-1 items-end"
          >
            <span className="sr-only">{`Day ${index + 1}: ${formatCrore(gross)}`}</span>
            <span
              aria-hidden="true"
              className="w-full rounded-t-[3px] bg-[var(--color-accent)]"
              style={{ height: `${Math.max(4, (gross / highest) * 100)}%` }}
            />
          </li>
        ))}
      </ol>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-[var(--color-muted)]">
        <span>Day 1: {formatCrore(days[0])}</span>
        <span>
          Day {days.length}: {formatCrore(days[days.length - 1])}
        </span>
      </div>
    </div>
  );
}

/** A film's box office at a glance, credited to T2BLive. */
export function BoxOfficePanel({ report }: { report: FilmReport }) {
  const hasDays = report.dailyGross.length >= 3;
  const recovery = report.recovery;

  return (
    <section id="box-office" className="mt-12 scroll-mt-[112px] lg:scroll-mt-6">
      <SectionHeader title="Box Office" href="/box-office" />
      <div className="rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5">
        <div className={cn("grid gap-6", hasDays && "lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10")}>
          <div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
              <Stat label="Worldwide gross" value={formatCrore(report.worldwideGross)} />
              <Stat
                label="Distributor share"
                value={formatCrore(report.worldwideShare)}
              />
              {report.teluguStatesGross ? (
                <Stat label="AP & Telangana gross" value={formatCrore(report.teluguStatesGross)} />
              ) : null}
              {report.breakEven ? (
                <Stat label="Break-even share" value={formatCrore(report.breakEven)} />
              ) : null}
            </dl>

            {recovery !== null || report.verdict ? (
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                {report.verdict ? (
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold",
                      verdictClass(report.verdict)
                    )}
                  >
                    {report.verdict}
                  </span>
                ) : null}
                {recovery !== null ? (
                  <div className="flex min-w-[180px] flex-1 items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
                      <div
                        className="h-full rounded-full bg-[var(--color-accent)]"
                        style={{ width: `${Math.min(100, recovery)}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--color-muted-strong)]">
                      {recovery >= 100 ? "Broke even" : `${recovery}% of break-even`}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          {hasDays ? <DailyBars dailyGross={report.dailyGross} /> : null}
        </div>

        <p className="mt-4 border-t border-[rgba(255,255,255,0.06)] pt-3 text-[11px] text-[var(--color-muted)]">
          {report.days ? `After ${report.days} days. ` : "Final figures. "}
          Estimates by{" "}
          <Link
            href={report.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[var(--color-accent)] hover:underline"
          >
            T2BLive
            <ExternalLink className="h-3 w-3" />
          </Link>
          , {formatDate(report.reportedOn)}.
        </p>
      </div>
    </section>
  );
}
