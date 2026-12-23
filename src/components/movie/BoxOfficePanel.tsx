import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DailyBars } from "@/components/box-office/DailyBars";
import {
  AREAS,
  consecutiveDays,
  RecoveryBar,
  SourceLink,
  Stat,
} from "@/components/box-office/report-parts";
import { VerdictBadge } from "@/components/box-office/VerdictBadge";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { cn, formatDate } from "@/lib/utils";
import { formatCrore, type FilmReport, type TheatreFigures } from "@/services/box-office";
import { sacnicFilmUrl, type SacnicDay, type SacnicDetails, type TheatreDay } from "@/services/sacnic";
import type { AreaSplit } from "@/services/t2blive";

const MAX_DAY_BARS = 14;
const TOP_CITIES = 3;
const COLUMNS = "lg:grid-cols-[1.1fr_1fr_1.1fr]";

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

/** Hidden on phones to keep the panel short; the full report has it. */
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

/** Today's shows so far, which the totals above don't include yet. */
function LiveLine({ day }: { day: TheatreDay }) {
  const gross = day.figures.find(({ label }) => label === "Gross")?.value;
  if (!gross) return null;
  return (
    <p className="mt-4 text-xs text-[var(--color-muted-strong)]">
      <span
        aria-hidden="true"
        className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#e07a6e] align-middle"
      />
      Day {day.day} so far: {gross} in India
      {day.occupancy ? `, ${Math.round(day.occupancy)}% full` : ""}{" "}
      <span className="text-[var(--color-muted)]">
        ({day.date}, {day.liveAsOf})
      </span>
    </p>
  );
}

function TopCities({ details }: { details: SacnicDetails }) {
  return (
    <div className="hidden min-w-0 lg:block">
      <h3 className="mb-2.5 text-xs text-[var(--color-muted-strong)]">
        Top cities on day {details.lastDay}
      </h3>
      <ul className="space-y-2 text-xs">
        {(details.latest?.breakdowns.cities ?? []).slice(0, TOP_CITIES).map((city) => (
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
  movieId: number;
  report: FilmReport | null;
  theatres: TheatreFigures | null;
}

/**
 * A film's box office at a glance. T2BLive's report leads; Sacnic adds
 * occupancy and India net, and stands in for films T2BLive doesn't cover.
 */
export function BoxOfficePanel({ movieId, report, theatres }: BoxOfficePanelProps) {
  const sacnicDays = consecutiveDays(theatres?.details ?? null);
  const amounts = report ? report.dailyGross : sacnicDays.map((item) => item.net);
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

  const reportHref = `/movie/${movieId}/box-office`;

  return (
    <section id="box-office" className="mt-12 scroll-mt-[112px] lg:scroll-mt-6">
      <SectionHeader title="Box Office" href={reportHref} linkText="Full report" />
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
                <RecoveryBar recovery={recovery} />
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
            <div>
              <OccupancyStats theatres={theatres} days={occupancy} />
              {theatres.isRunning && theatres.details?.live ? (
                <LiveLine day={theatres.details.live} />
              ) : null}
            </div>
            <OccupancyBars days={occupancy} className="h-14" />
            {theatres.isRunning && theatres.details?.latest?.breakdowns.cities ? (
              <TopCities details={theatres.details} />
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 border-t border-[rgba(255,255,255,0.06)] pt-4">
          <Link
            href={reportHref}
            className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(194,154,98,0.46)] bg-[var(--color-accent-soft)] px-4 py-2 text-sm font-semibold text-[var(--color-accent)] transition-colors hover:bg-[rgba(194,154,98,0.24)]"
          >
            {report ? "Daily collections, areas and business" : "Daily collections and occupancy"}
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>

        <p className="mt-3 text-[11px] text-[var(--color-muted)]">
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
