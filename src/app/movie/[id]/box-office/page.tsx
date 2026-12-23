import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { AreaTable } from "@/components/box-office/AreaTable";
import { DailyBars } from "@/components/box-office/DailyBars";
import { DailyTable } from "@/components/box-office/DailyTable";
import {
  consecutiveDays,
  RecoveryBar,
  SourceLink,
} from "@/components/box-office/report-parts";
import { VerdictBadge } from "@/components/box-office/VerdictBadge";
import { getBoxOfficeRecord, hasDatabaseConfiguration } from "@/lib/database";
import { movieShareImage, pageMetadata } from "@/lib/seo";
import { cn, formatDate, getImageUrl } from "@/lib/utils";
import {
  formatCroreExact,
  getMovieBoxOffice,
  type FilmReport,
  type TheatreFigures,
} from "@/services/box-office";
import { sacnicFilmUrl, type SacnicDay } from "@/services/sacnic";
import { getMovieDetailsWithFallback } from "@/services/telugu-movies";

export const dynamic = "force-dynamic";

interface Props {
  params: { id: string };
}

const MAX_OCCUPANCY_BARS = 21;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    const id = Number(params.id);
    const movie = await getMovieDetailsWithFallback(id);
    const earnings = await getMovieBoxOffice(id, movie.revenue);
    const gross = earnings.worldwide?.gross;
    return pageMetadata({
      title: `${movie.title} Box Office Collections`,
      description: `${movie.title} box office${gross ? `: ${gross} worldwide` : ""}. Day-wise collections, area-wise share, business, break-even and occupancy.`,
      path: `/movie/${id}/box-office`,
      image: movieShareImage(movie),
    });
  } catch {
    return { title: "Box Office" };
  }
}

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-[112px] lg:scroll-mt-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
          {title}
        </h2>
        {note ? <p className="text-xs text-[var(--color-muted-strong)]">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

interface Figure {
  label: string;
  value: string;
  note?: string;
  tone?: "good" | "bad";
}

function summaryFigures(report: FilmReport | null, theatres: TheatreFigures | null): Figure[] {
  const figures: Figure[] = [];
  if (report) {
    figures.push({
      label: "Distributor share",
      value: formatCroreExact(report.worldwideShare),
      note: "Kept after theatre costs and taxes",
    });
    if (report.teluguStatesGross) {
      figures.push({ label: "AP & Telangana gross", value: formatCroreExact(report.teluguStatesGross) });
    }
  }
  if (theatres?.film.indiaNet) {
    figures.push({
      label: "India net",
      value: formatCroreExact(theatres.film.indiaNet),
      note: "After tax, all languages",
    });
  }
  if (report?.business) {
    figures.push({
      label: "Business",
      value: formatCroreExact(report.business),
      note: "Paid by distributors",
    });
  }
  if (report?.breakEven) {
    const profit = report.worldwideShare - report.breakEven;
    figures.push({
      label: "Break-even",
      value: formatCroreExact(report.breakEven),
      note: "Share needed to recover costs",
    });
    figures.push({
      label: profit >= 0 ? "Profit" : report.days ? "Still to recover" : "Loss",
      value: formatCroreExact(Math.abs(profit)),
      note: "For distributors",
      tone: profit >= 0 ? "good" : "bad",
    });
  }
  return figures;
}

function Summary({ report, theatres }: { report: FilmReport | null; theatres: TheatreFigures | null }) {
  const figures = summaryFigures(report, theatres);
  const recovery = report?.recovery ?? null;
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5">
      <dl className="grid grid-cols-2 gap-x-5 gap-y-5 sm:grid-cols-3">
        {figures.map(({ label, value, note, tone }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-[var(--color-muted-strong)]">{label}</dt>
            <dd
              className={cn(
                "mt-0.5 font-[family-name:var(--font-heading)] text-xl font-bold",
                tone === "good" && "text-[#8fd6ac]",
                tone === "bad" && "text-[#f0a8a0]",
                !tone && "text-[var(--color-text)]"
              )}
            >
              {value}
            </dd>
            {note ? <dd className="text-[11px] text-[var(--color-muted)]">{note}</dd> : null}
          </div>
        ))}
      </dl>
      {recovery !== null ? (
        <div className="mt-6">
          <RecoveryBar recovery={recovery} />
          <p className="mt-1.5 text-xs text-[var(--color-muted-strong)]">
            {recovery >= 100
              ? `Broke even: earned ${recovery}% of its target`
              : `Reached ${recovery}% of its break-even target`}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Theatres({ theatres, days }: { theatres: TheatreFigures; days: SacnicDay[] }) {
  const { details, isRunning } = theatres;
  const shown = days.slice(0, MAX_OCCUPANCY_BARS);
  const cities = isRunning ? (details?.cities ?? []) : [];
  return (
    <div
      className={cn(
        "grid gap-8 rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5",
        cities.length > 0 && "lg:grid-cols-2 lg:gap-10"
      )}
    >
      <div className="min-w-0">
        <h3 className="mb-3 text-xs text-[var(--color-muted-strong)]">Occupancy by day, India</h3>
        <DailyBars
          values={shown.map((item) => item.occupancy ?? 0)}
          className="h-32"
          barClassName="bg-[#7f8aa8]"
          tooltip={(value, index) =>
            `Day ${shown[index].day}: ${Math.round(value)}%${
              shown[index].shows ? `, ${shown[index].shows?.toLocaleString("en-IN")} shows` : ""
            }`
          }
        />
        <div className="mt-1.5 flex justify-between border-t border-[rgba(255,255,255,0.08)] pt-1.5 text-[11px] text-[var(--color-muted)]">
          <span>Day 1: {Math.round(shown[0].occupancy ?? 0)}%</span>
          <span>
            Day {shown.length}: {Math.round(shown[shown.length - 1].occupancy ?? 0)}%
          </span>
        </div>
      </div>
      {cities.length ? (
        <div className="min-w-0">
          <table className="w-full text-sm">
            <caption className="mb-2 text-left text-xs text-[var(--color-muted-strong)]">
              Top cities on day {details?.lastDay}
            </caption>
            <thead className="text-xs text-[var(--color-muted)]">
              <tr className="border-b border-[rgba(255,255,255,0.08)]">
                <th scope="col" className="py-1.5 text-left font-medium">City</th>
                <th scope="col" className="py-1.5 text-right font-medium">Of the day&apos;s gross</th>
                <th scope="col" className="py-1.5 text-right font-medium">Occupancy</th>
              </tr>
            </thead>
            <tbody>
              {cities.map((city) => (
                <tr key={city.name} className="border-b border-[rgba(255,255,255,0.05)] last:border-b-0">
                  <th scope="row" className="py-1.5 text-left font-normal text-[var(--color-text)]">
                    {city.name}
                  </th>
                  <td className="py-1.5 text-right tabular-nums text-[var(--color-muted-strong)]">
                    {city.share.toFixed(1)}%
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-[var(--color-muted-strong)]">
                    {city.occupancy ? `${Math.round(city.occupancy)}%` : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export default async function MovieBoxOfficePage({ params }: Props) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const movie = await getMovieDetailsWithFallback(id).catch(() => null);
  if (!movie) notFound();
  const [{ report, theatres, worldwide }, edited] = await Promise.all([
    getMovieBoxOffice(id, movie.revenue),
    hasDatabaseConfiguration() ? getBoxOfficeRecord(id).catch(() => null) : null,
  ]);
  if (!report && !theatres) redirect(`/movie/${id}`);

  const sacnicDays = consecutiveDays(theatres?.details ?? null);
  const hasOccupancy = sacnicDays.filter((item) => item.occupancy !== null).length >= 3;
  const hasDaily = (report?.dailyGross.length ?? 0) > 0 || sacnicDays.length > 0;
  const headline = edited?.worldwide_gross ?? worldwide?.gross ?? null;
  const runDays = edited ? null : (report?.days ?? null);

  return (
    <div className="app-page-shell-detail pb-16 pt-6">
      <div className="mx-auto max-w-[960px]">
        <Link
          href={`/movie/${id}#box-office`}
          className="mb-5 inline-flex items-center gap-2 text-sm text-[var(--color-muted-strong)] transition-colors hover:text-[var(--color-text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {movie.title}
        </Link>

        <section id="summary" className="scroll-mt-[112px] lg:scroll-mt-6">
          <header className="mb-5 flex gap-4 sm:gap-6">
            <div className="relative h-[132px] w-[88px] shrink-0 overflow-hidden rounded-xl bg-[var(--color-bg-deep)] sm:h-[168px] sm:w-28">
              {movie.poster_path ? (
                <Image
                  src={getImageUrl(movie.poster_path, "w300")}
                  alt=""
                  fill
                  sizes="112px"
                  className="object-cover"
                />
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col justify-center">
              <h1 className="font-[family-name:var(--font-heading)] text-xl font-bold leading-tight text-[var(--color-text)] sm:text-3xl">
                {movie.title} box office
              </h1>
              {headline ? (
                <>
                  <p className="mt-3 text-xs text-[var(--color-muted-strong)]">
                    Worldwide gross{runDays ? ` in ${runDays} days` : ""}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-[family-name:var(--font-heading)] text-3xl font-bold text-[var(--color-accent-strong)] sm:text-4xl">
                      {headline}
                    </span>
                    {report?.verdict ? (
                      <VerdictBadge verdict={report.verdict} className="px-2 text-xs" />
                    ) : null}
                  </p>
                </>
              ) : null}
            </div>
          </header>
          <Summary report={report} theatres={theatres} />
        </section>

        {hasDaily ? (
          <Section
            id="daily"
            title="Daily collections"
            note={report?.dailyGross.length ? "Premieres are counted in day 1" : undefined}
          >
            <DailyTable report={report} sacnicDays={sacnicDays} />
          </Section>
        ) : null}

        {report?.areas ? (
          <Section
            id="areas"
            title={
              report.businessAreas && report.areas.basis === "share"
                ? "Business and share by area"
                : report.areas.basis === "share"
                  ? "Share by area"
                  : "Gross by area"
            }
          >
            <AreaTable areas={report.areas} business={report.businessAreas ?? null} />
          </Section>
        ) : null}

        {theatres && hasOccupancy ? (
          <Section id="theatres" title="In theatres">
            <Theatres theatres={theatres} days={sacnicDays} />
          </Section>
        ) : null}

        <p className="mt-8 text-xs leading-6 text-[var(--color-muted)]">
          {edited ? "The worldwide gross was set by our editors. " : ""}
          {report ? (
            <>
              Gross, share, business and break-even are estimates by{" "}
              <SourceLink href={report.url}>T2BLive</SourceLink>, {formatDate(report.reportedOn)}
              {report.days ? "" : " (final)"}.{" "}
            </>
          ) : null}
          {theatres ? (
            <>
              India net{report ? "" : ", gross"}, occupancy and shows are estimates by{" "}
              <SourceLink href={sacnicFilmUrl(theatres.film.slug)}>Sacnic</SourceLink>.{" "}
            </>
          ) : null}
          1 Cr (crore) is 10 million rupees; 1 L (lakh) is 100 thousand.
        </p>
      </div>
    </div>
  );
}
