import Image from "next/image";
import Link from "next/link";
import { verdictClass } from "@/components/movie/BoxOfficePanel";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { pageMetadata } from "@/lib/seo";
import { cn, formatDate, getImageUrl } from "@/lib/utils";
import {
  getBoxOfficeTables,
  type BoxOfficeEntry,
  type BoxOfficeTable,
} from "@/services/box-office";

export const dynamic = "force-dynamic";

interface BoxOfficePageProps {
  searchParams: { view?: string | string[] };
}

function pickTable(tables: BoxOfficeTable[], view: string | string[] | undefined) {
  const wanted = Array.isArray(view) ? view[0] : view;
  return tables.find((table) => table.view === wanted) ?? tables[0];
}

function tableHref(table: BoxOfficeTable, tables: BoxOfficeTable[]) {
  return table === tables[0] ? "/box-office" : `/box-office?view=${table.view}`;
}

export async function generateMetadata({ searchParams }: BoxOfficePageProps) {
  const tables = await getBoxOfficeTables();
  const table = pickTable(tables, searchParams.view);
  if (!table) {
    return pageMetadata({
      title: "Telugu Box Office",
      description: "The highest-grossing Telugu movies, worldwide and by region.",
      path: "/box-office",
    });
  }
  const leaders = table.entries
    .slice(0, 3)
    .map((entry) => `${entry.title} (${entry.gross})`)
    .join(", ");
  return pageMetadata({
    title: table.title,
    description: `${table.measure} of the top ${table.entries.length} Telugu movies, led by ${leaders}.`,
    path: tableHref(table, tables),
  });
}

function SourceLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-2 hover:text-[var(--color-text)]"
    >
      {children}
    </a>
  );
}

/** Films with the same figure share a rank. */
function withRanks(entries: BoxOfficeEntry[]) {
  let rank = 0;
  return entries.map((entry, index) => {
    if (index === 0 || entry.gross !== entries[index - 1].gross) rank = index + 1;
    return { entry, rank };
  });
}

function GrossRow({ entry, rank, share }: { entry: BoxOfficeEntry; rank: number; share: number }) {
  const released = entry.releaseDate ? formatDate(entry.releaseDate) : entry.year;
  const content = (
    <>
      <span
        className={cn(
          "w-7 shrink-0 text-center font-[family-name:var(--font-heading)] text-lg font-bold tabular-nums",
          rank <= 3 ? "text-[var(--color-accent-strong)]" : "text-[var(--color-muted)]"
        )}
      >
        {rank}
      </span>
      <div className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-md bg-[var(--color-bg-deep)]">
        {entry.posterPath ? (
          <Image
            src={getImageUrl(entry.posterPath, "w200")}
            alt=""
            fill
            sizes="48px"
            className="object-cover"
          />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="line-clamp-2 text-sm font-semibold text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)] sm:text-base">
            {entry.title}{" "}
            {entry.verdict ? (
              <span
                className={cn(
                  "inline-block rounded-full border px-2 py-0.5 align-middle text-[10px] font-semibold",
                  verdictClass(entry.verdict)
                )}
              >
                {entry.verdict}
              </span>
            ) : null}
          </p>
          <p className="shrink-0 text-right font-[family-name:var(--font-heading)] text-sm font-bold tabular-nums text-[var(--color-accent-strong)] sm:text-base">
            {entry.gross}
          </p>
        </div>
        <p className="mt-0.5 text-xs text-[var(--color-muted-strong)]">
          {released}
          {entry.days ? ` · ${entry.days} days` : ""}
          {entry.share ? ` · Share ${entry.share}` : ""}
          {entry.source === "editor" ? ` · ${entry.editorNote || "Updated by our editors"}` : ""}
          <span className="text-[var(--color-muted)]">
            {entry.source === "t2blive" ? " · T2BLive" : entry.source === "editor" ? "" : " · Wikipedia"}
          </span>
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.06)]">
          <div
            className="h-full rounded-full bg-[var(--color-accent)]"
            style={{ width: `${Math.max(2, share * 100)}%` }}
          />
        </div>
      </div>
    </>
  );
  const className = "group flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4";

  return entry.movieId ? (
    <Link
      href={`/movie/${entry.movieId}`}
      className={cn(className, "transition-colors hover:bg-[rgba(255,255,255,0.03)]")}
    >
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

export default async function BoxOfficePage({ searchParams }: BoxOfficePageProps) {
  const tables = await getBoxOfficeTables();
  const table = pickTable(tables, searchParams.view);

  if (!table) {
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Box Office" />
        <p className="py-16 text-center text-sm text-[var(--color-muted)]">
          Box office figures aren&apos;t available right now. Please check back soon.
        </p>
      </div>
    );
  }

  const highest = Math.max(...table.entries.map((entry) => entry.amount), 1);

  return (
    <div className="app-page-shell py-8">
      <div className="mx-auto max-w-[960px]">
        <SectionHeader title="Box Office" />

        <nav aria-label="Box office lists" className="mb-6 flex flex-wrap gap-2">
          {tables.map((item) => (
            <Link
              key={item.view}
              href={tableHref(item, tables)}
              aria-current={item.view === table.view ? "page" : undefined}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-medium transition",
                item.view === table.view
                  ? "border-[rgba(194,154,98,0.46)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : "border-[var(--color-border)] text-[var(--color-muted-strong)] hover:border-[rgba(194,154,98,0.4)] hover:text-[var(--color-text)]"
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
            {table.title}
          </h2>
          <p className="text-xs text-[var(--color-muted-strong)]">{table.measure}</p>
        </div>

        <ol className="divide-y divide-[rgba(255,255,255,0.05)] overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          {withRanks(table.entries).map(({ entry, rank }) => (
            <li key={`${entry.title}-${entry.year}`}>
              <GrossRow entry={entry} rank={rank} share={entry.amount / highest} />
            </li>
          ))}
        </ol>

        <p className="mt-4 text-xs leading-6 text-[var(--color-muted)]">
          Estimates as of {formatDate(table.asOf)}, from{" "}
          <SourceLink href="https://t2blive.com/">T2BLive</SourceLink> first, then{" "}
          <SourceLink href="https://en.wikipedia.org/wiki/List_of_highest-grossing_Telugu_films">
            Wikipedia
          </SourceLink>{" "}
          (CC BY-SA). Share is what distributors keep after theatre costs and taxes. A range
          means reports differ. 1 Cr (crore) is 10 million rupees.
        </p>
        <p className="mt-1 text-xs leading-6 text-[var(--color-muted)]">
          More trackers: <SourceLink href="https://tracktollywood.com/">Track Tollywood</SourceLink>,{" "}
          <SourceLink href="https://www.sacnilk.com/">Sacnilk</SourceLink>,{" "}
          <SourceLink href="https://tollybo.com/">TollyBO</SourceLink>
        </p>
      </div>
    </div>
  );
}
