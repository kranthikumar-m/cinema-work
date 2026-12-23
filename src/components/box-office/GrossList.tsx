import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn, formatDate, getImageUrl } from "@/lib/utils";
import type { BoxOfficeEntry, BoxOfficeTable } from "@/services/box-office";
import { VerdictBadge } from "./VerdictBadge";

const PODIUM_SIZE = 3;
// Rank, poster, title, share, break-even, main figure.
const COLUMNS = "sm:grid-cols-[32px_40px_minmax(0,1fr)_88px_88px_120px]";

interface RankedEntry {
  entry: BoxOfficeEntry;
  rank: number;
}

/** Films with the same figure share a rank. */
function withRanks(entries: BoxOfficeEntry[]): RankedEntry[] {
  let rank = 0;
  return entries.map((entry, index) => {
    if (index === 0 || entry.gross !== entries[index - 1].gross) rank = index + 1;
    return { entry, rank };
  });
}

function sourceName(entry: BoxOfficeEntry): string {
  if (entry.source === "t2blive") return "T2BLive";
  if (entry.source === "sacnic") return "Sacnic";
  if (entry.source === "editor") return entry.editorNote || "Our editors";
  return "Wikipedia";
}

function figureClass(entry: BoxOfficeEntry): string {
  return entry.amount < 0 ? "text-[#f0a8a0]" : "text-[var(--color-accent-strong)]";
}

/** Films known only from Wikipedia have no report page. */
function hasReport(entry: BoxOfficeEntry): boolean {
  return entry.source === "t2blive" || entry.source === "sacnic";
}

function EntryLink({
  entry,
  className,
  children,
}: {
  entry: BoxOfficeEntry;
  className: string;
  children: ReactNode;
}) {
  return entry.movieId ? (
    <Link
      href={`/movie/${entry.movieId}${hasReport(entry) ? "/box-office" : "#box-office"}`}
      className={cn("group transition-colors", className)}
    >
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function Poster({ entry, className, sizes }: { entry: BoxOfficeEntry; className: string; sizes: string }) {
  return (
    <div className={cn("relative shrink-0 overflow-hidden bg-[var(--color-bg-deep)]", className)}>
      {entry.posterPath ? (
        <Image
          src={getImageUrl(entry.posterPath, "w300")}
          alt=""
          fill
          sizes={sizes}
          className="object-cover"
        />
      ) : null}
    </div>
  );
}

function PodiumCard({ entry, rank }: RankedEntry) {
  return (
    <EntryLink
      entry={entry}
      className="flex h-full flex-col gap-2.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 hover:border-[rgba(194,154,98,0.4)] sm:flex-row sm:gap-4 sm:p-3"
    >
      <div className="relative">
        <Poster
          entry={entry}
          className="aspect-[2/3] w-full rounded-lg sm:w-[92px]"
          sizes="(min-width: 640px) 92px, 33vw"
        />
        <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-accent)] font-[family-name:var(--font-heading)] text-xs font-bold text-[#17120a]">
          {rank}
        </span>
      </div>
      <div className="min-w-0 px-0.5 pb-1 sm:flex sm:flex-col sm:justify-center sm:px-0">
        <p
          className={cn(
            "font-[family-name:var(--font-heading)] text-[15px] font-bold leading-5 sm:text-2xl sm:leading-8",
            figureClass(entry)
          )}
        >
          {entry.gross}
        </p>
        <p className="mt-0.5 line-clamp-2 text-xs font-semibold leading-4 text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)] sm:text-sm sm:leading-5">
          {entry.title}
        </p>
        <p className="mt-1 hidden text-xs text-[var(--color-muted-strong)] sm:block">
          {entry.releaseDate ? formatDate(entry.releaseDate) : entry.year}
        </p>
        <p className="mt-1 text-[11px] text-[var(--color-muted)]">{sourceName(entry)}</p>
        {entry.verdict ? (
          <div className="mt-1.5">
            <VerdictBadge verdict={entry.verdict} />
          </div>
        ) : null}
      </div>
    </EntryLink>
  );
}

function ListRow({ entry, rank, hasShares }: RankedEntry & { hasShares: boolean }) {
  return (
    <EntryLink
      entry={entry}
      className={cn(
        "grid grid-cols-[24px_40px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 hover:bg-[rgba(255,255,255,0.03)] sm:gap-4 sm:px-4",
        hasShares && COLUMNS
      )}
    >
      <span className="text-center font-[family-name:var(--font-heading)] text-sm font-bold tabular-nums text-[var(--color-muted)]">
        {rank}
      </span>
      <Poster entry={entry} className="h-[60px] w-10 rounded-md" sizes="40px" />
      <div className="min-w-0">
        <p className="line-clamp-2 text-sm font-semibold leading-5 text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)]">
          {entry.title}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-muted-strong)]">
          {entry.verdict ? <VerdictBadge verdict={entry.verdict} /> : null}
          <span>
            {entry.releaseDate ? formatDate(entry.releaseDate) : entry.year}
            {entry.days ? ` · ${entry.days} days` : ""}
            <span className="text-[var(--color-muted)]"> · {sourceName(entry)}</span>
          </span>
        </p>
      </div>
      {hasShares ? (
        <>
          <span className="hidden text-right text-sm tabular-nums text-[var(--color-muted-strong)] sm:block">
            {entry.share ?? "–"}
          </span>
          <span className="hidden text-right text-sm tabular-nums text-[var(--color-muted-strong)] sm:block">
            {entry.recovery ? `${entry.recovery}%` : "–"}
          </span>
        </>
      ) : null}
      <span
        className={cn(
          "text-right font-[family-name:var(--font-heading)] text-sm font-bold tabular-nums sm:text-base",
          figureClass(entry)
        )}
      >
        {entry.gross}
      </span>
    </EntryLink>
  );
}

/** The top three as cards, the rest as a compact table. */
export function GrossList({ table }: { table: BoxOfficeTable }) {
  const ranked = withRanks(table.entries);
  const rest = ranked.slice(PODIUM_SIZE);
  const hasShares = rest.filter(({ entry }) => entry.share).length > rest.length / 2;

  return (
    <>
      <ol className="grid grid-cols-3 gap-2 sm:gap-3">
        {ranked.slice(0, PODIUM_SIZE).map(({ entry, rank }) => (
          <li key={`${entry.title}-${entry.year}`}>
            <PodiumCard entry={entry} rank={rank} />
          </li>
        ))}
      </ol>
      {rest.length ? (
        <div className="mt-3 overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          {hasShares ? (
            <div
              aria-hidden="true"
              className={cn(
                "hidden gap-4 border-b border-[rgba(255,255,255,0.06)] px-4 py-2 text-right text-xs text-[var(--color-muted)] sm:grid",
                COLUMNS
              )}
            >
              <span className="col-start-4">Share</span>
              <span>Break-even</span>
              <span>{table.unit}</span>
            </div>
          ) : null}
          <ol start={PODIUM_SIZE + 1} className="divide-y divide-[rgba(255,255,255,0.05)]">
            {rest.map(({ entry, rank }) => (
              <li key={`${entry.title}-${entry.year}`}>
                <ListRow entry={entry} rank={rank} hasShares={hasShares} />
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
}
