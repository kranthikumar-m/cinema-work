import { ChevronDown, ExternalLink } from "lucide-react";
import { DailyBars } from "@/components/box-office/DailyBars";
import { VerdictBadge } from "@/components/box-office/VerdictBadge";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { cn, formatDate } from "@/lib/utils";
import { formatCrore, type FilmReport, type TheatreFigures } from "@/services/box-office";
import { sacnicFilmUrl, type SacnicDay, type SacnicDetails } from "@/services/sacnic";
import type { AreaSplit } from "@/services/t2blive";

const MAX_DAY_BARS = 14;
const MAX_TABLE_DAYS = 28;
const COLUMNS = "lg:grid-cols-[1.1fr_1fr_1.1fr]";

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

interface DayFigures {
  amount: number;
  occupancy: number | null;
}

function DayTable({ days }: { days: DayFigures[] }) {
  return (
    <ol className="mt-3 grid gap-x-8 text-xs sm:grid-cols-2 lg:grid-cols-4">
      {days.map(({ amount, occupancy }, index) => {
        const before = days[index - 1]?.amount;
        const change = before ? Math.round((amount / before - 1) * 100) : null;
        return (
          <li
            key={index}
            className="flex items-baseline gap-2 border-b border-[rgba(255,255,255,0.05)] py-1.5"
          >
            <span className="w-11 text-[var(--color-muted-strong)]">Day {index + 1}</span>
            {occupancy !== null ? (
              <span className="tabular-nums text-[var(--color-muted)]">
                {Math.round(occupancy)}% occ.
              </span>
            ) : null}
            <span className="ml-auto tabular-nums text-[var(--color-text)]">
              {formatCrore(amount)}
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

function SourceLink({ href, children }: { href: string; children: string }) {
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

/** Sacnic's days from day 1 up to the first gap. */
function consecutiveDays(details: SacnicDetails | null): SacnicDay[] {
  const days = details?.days ?? [];
  const gap = days.findIndex((item, index) => item.day !== index + 1);
  return gap === -1 ? days : days.slice(0, gap);
}

/** The days worth charting, or none when there are too few to show a trend. */
function occupancyDays(days: SacnicDay[]): SacnicDay[] {
  const shown = days.filter((item) => item.occupancy !== null).slice(0, MAX_DAY_BARS);
  return shown.length >= 3 ? shown : [];
}

function OccupancyStats({ theatres, days }: { theatres: TheatreFigures; days: SacnicDay[] }) {
  const { film, details, isRunning } = theatres;
  const latest = isRunning ? details?.latest : null;
  const first = days[0];
  const best = days.reduce((a, b) => ((b.occupancy ?? 0) > (a.occupancy ?? 0) ? b : a), first);

  return (
    <dl className="grid grid-cols-3 gap-3">
      <Stat label="India net" value={formatCrore(film.indiaNet ?? 0)} />
      {first ? (
        <Stat
          label={latest ? `Day ${details?.lastDay} occupancy` : "Day 1 occupancy"}
          value={`${Math.round(latest?.occupancy ?? first.occupancy ?? 0)}%`}
        />
      ) : null}
      {latest?.shows ? (
        <Stat label="Shows that day" value={latest.shows.toLocaleString("en-IN")} />
      ) : best && best !== first ? (
        <Stat label={`Best, day ${best.day}`} value={`${Math.round(best.occupancy ?? 0)}%`} />
      ) : first?.shows ? (
        <Stat label="Day 1 shows" value={first.shows.toLocaleString("en-IN")} />
      ) : null}
    </dl>
  );
}

/** Hidden on phones, where the day-by-day table carries the same figures. */
function OccupancyBars({ days, className }: { days: SacnicDay[]; className?: string }) {
  const last = days[days.length - 1];
  return (
    <div className="hidden min-w-0 flex-col lg:flex">
      <h3 className="mb-2.5 text-xs text-[var(--color-muted-strong)]">Occupancy by day, India</h3>
      <DailyBars
        values={days.map((item) => item.occupancy ?? 0)}
        className={className}
        barClassName="bg-[#7f8aa8]"
        tooltip={(value, index) => {
          const { day, shows } = days[index];
          return `Day ${day}: ${Math.round(value)}%${
            shows ? `, ${shows.toLocaleString("en-IN")} shows` : ""
          }`;
        }}
      />
      <div className="mt-1.5 flex justify-between border-t border-[rgba(255,255,255,0.08)] pt-1.5 text-[11px] text-[var(--color-muted)]">
        <span>
          Day {days[0].day}: {Math.round(days[0].occupancy ?? 0)}%
        </span>
        <span>
          Day {last.day}: {Math.round(last.occupancy ?? 0)}%
        </span>
      </div>
    </div>
  );
}

function TopCities({ details }: { details: SacnicDetails }) {
  return (
    <div className="hidden min-w-0 lg:block">
      <h3 className="mb-2.5 text-xs text-[var(--color-muted-strong)]">
        Top cities on day {details.lastDay}
      </h3>
      <ul className="space-y-2 text-xs">
        {details.cities.map((city) => (
          <li key={city.name} className="flex justify-between gap-3">
            <span className="truncate text-[var(--color-text)]">{city.name}</span>
            <span className="tabular-nums text-[var(--color-muted-strong)]">
              {Math.round(city.share)}% of the day
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface BoxOfficePanelProps {
  report: FilmReport | null;
  theatres: TheatreFigures | null;
}

/**
 * A film's box office at a glance. T2BLive's report leads; Sacnic adds
 * occupancy and India net, and stands in for films T2BLive doesn't cover.
 */
export function BoxOfficePanel({ report, theatres }: BoxOfficePanelProps) {
  const sacnicDays = consecutiveDays(theatres?.details ?? null);
  const amounts = report ? report.dailyGross : sacnicDays.map((item) => item.net);
  const dayFigures = amounts.map((amount, index) => ({
    amount,
    occupancy: sacnicDays[index]?.occupancy ?? null,
  }));
  const bars = amounts.slice(0, MAX_DAY_BARS);
  const hasDays = bars.length >= 3;
  const areas = report?.areas ?? null;
  const occupancy = occupancyDays(sacnicDays);
  // Without a T2BLive report everything fits in one row.
  const occupancyInMainRow = !report && occupancy.length > 0;
  const columns = 1 + Number(hasDays) + Number(Boolean(areas) || occupancyInMainRow);
  const recovery = report?.recovery ?? null;
  const total = report?.worldwideGross ?? theatres?.film.worldwideGross ?? null;
  const runDays = report ? report.days : theatres?.isRunning ? theatres.details?.lastDay : null;

  return (
    <section id="box-office" className="mt-12 scroll-mt-[112px] lg:scroll-mt-6">
      <SectionHeader title="Box Office" href="/box-office" />
      <div className="rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5">
        <div
          className={cn(
            "grid gap-7 lg:gap-10",
            columns === 3 && COLUMNS,
            columns === 2 && "lg:grid-cols-2"
          )}
        >
          <div>
            <p className="text-xs text-[var(--color-muted-strong)]">
              {total ? "Worldwide gross" : "India net"}
              {runDays ? ` in ${runDays} days` : ""}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-[family-name:var(--font-heading)] text-3xl font-bold text-[var(--color-accent-strong)]">
                {formatCrore(total ?? theatres?.film.indiaNet ?? 0)}
              </span>
              {report?.verdict ? (
                <VerdictBadge verdict={report.verdict} className="px-2 text-xs" />
              ) : null}
            </p>
            {report ? (
              <dl className="mt-4 grid grid-cols-3 gap-3">
                <Stat label="Share" value={formatCrore(report.worldwideShare)} />
                {report.breakEven ? (
                  <Stat label="Break-even" value={formatCrore(report.breakEven)} />
                ) : null}
                {report.teluguStatesGross ? (
                  <Stat label="AP & TG gross" value={formatCrore(report.teluguStatesGross)} />
                ) : null}
              </dl>
            ) : theatres && total ? (
              <div className="mt-4">
                <OccupancyStats theatres={theatres} days={occupancy} />
              </div>
            ) : null}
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
                {report ? "Worldwide gross by day" : "India net by day"}
              </h3>
              <DailyBars
                values={bars}
                tooltip={(value, index) => `Day ${index + 1}: ${formatCrore(value)}`}
                className="h-16 lg:h-auto lg:min-h-24 lg:flex-1"
              />
              <div className="mt-1.5 flex justify-between border-t border-[rgba(255,255,255,0.08)] pt-1.5 text-[11px] text-[var(--color-muted)]">
                <span>Day 1: {formatCrore(bars[0])}</span>
                <span>
                  Day {bars.length}: {formatCrore(bars[bars.length - 1])}
                </span>
              </div>
            </div>
          ) : null}

          {areas ? <AreaBars areas={areas} /> : null}
          {occupancyInMainRow ? (
            <OccupancyBars days={occupancy} className="min-h-24 flex-1" />
          ) : null}
        </div>

        {report && theatres && occupancy.length ? (
          <div
            className={cn(
              "mt-6 grid gap-6 border-t border-[rgba(255,255,255,0.06)] pt-5 lg:gap-10",
              COLUMNS
            )}
          >
            <OccupancyStats theatres={theatres} days={occupancy} />
            <OccupancyBars days={occupancy} className="h-14" />
            {theatres.isRunning && theatres.details?.cities.length ? (
              <TopCities details={theatres.details} />
            ) : null}
          </div>
        ) : null}

        {hasDays ? (
          <details className="group mt-5 border-t border-[rgba(255,255,255,0.06)] pt-3">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)] [&::-webkit-details-marker]:hidden">
              Day-by-day figures
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <DayTable days={dayFigures.slice(0, MAX_TABLE_DAYS)} />
          </details>
        ) : null}

        <p
          className={cn(
            "text-[11px] text-[var(--color-muted)]",
            hasDays ? "mt-3" : "mt-5 border-t border-[rgba(255,255,255,0.06)] pt-3"
          )}
        >
          Estimates by{" "}
          {report ? (
            <>
              <SourceLink href={report.url}>T2BLive</SourceLink>, {formatDate(report.reportedOn)}
              {report.days ? "" : " (final)"}
            </>
          ) : null}
          {theatres && (!report || occupancy.length) ? (
            <>
              {report ? "; India net and occupancy by " : ""}
              <SourceLink href={sacnicFilmUrl(theatres.film.slug)}>Sacnic</SourceLink>
            </>
          ) : null}
          .{report ? " Share is what distributors keep." : ""}
        </p>
      </div>
    </section>
  );
}
