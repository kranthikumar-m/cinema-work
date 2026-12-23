import Image from "next/image";
import Link from "next/link";
import { cn, getImageUrl } from "@/lib/utils";
import { formatCrore, type RunningFilm } from "@/services/box-office";
import { DailyBars } from "./DailyBars";

const MAX_FILMS = 3;

function Change({ change }: { change: number }) {
  if (change === 0) return <span className="text-[var(--color-muted-strong)]">no change</span>;
  return (
    <span className={change > 0 ? "text-[#8fd6ac]" : "text-[#f0a8a0]"}>
      {change > 0 ? "▲" : "▼"} {Math.abs(change)}%
    </span>
  );
}

/** Films with fresh daily reports: total so far, the latest day and the trend. */
export function RunningFilms({ films }: { films: RunningFilm[] }) {
  if (!films.length) return null;
  const shown = films.slice(0, MAX_FILMS);

  return (
    <section className="mb-8">
      <h2 className="mb-3 font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
        In theatres now
      </h2>
      <ul className={cn("grid gap-3 sm:grid-cols-2", shown.length > 2 && "lg:grid-cols-3")}>
        {shown.map(({ report, latestDay, change }) => (
          <li key={report.movieId}>
            <Link
              href={`/movie/${report.movieId}#box-office`}
              className="group flex gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 transition-colors hover:border-[rgba(194,154,98,0.4)]"
            >
              <div className="relative h-[108px] w-[72px] shrink-0 overflow-hidden rounded-lg bg-[var(--color-bg-deep)]">
                {report.posterPath ? (
                  <Image
                    src={getImageUrl(report.posterPath, "w200")}
                    alt=""
                    fill
                    sizes="72px"
                    className="object-cover"
                  />
                ) : null}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate text-sm font-semibold text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)]">
                  {report.title}
                </p>
                <p className="mt-0.5 font-[family-name:var(--font-heading)] text-xl font-bold leading-7 text-[var(--color-accent-strong)]">
                  {formatCrore(report.worldwideGross)}
                  <span className="ml-2 font-[family-name:var(--font-body)] text-xs font-normal text-[var(--color-muted-strong)]">
                    in {report.days} days
                  </span>
                </p>
                {latestDay ? (
                  <p className="text-xs text-[var(--color-muted-strong)]">
                    Day {report.days}: {formatCrore(latestDay)}{" "}
                    {change !== null ? <Change change={change} /> : null}
                  </p>
                ) : null}
                {report.dailyGross.length >= 3 ? (
                  <DailyBars dailyGross={report.dailyGross} className="mt-auto h-6 pt-1" />
                ) : null}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
