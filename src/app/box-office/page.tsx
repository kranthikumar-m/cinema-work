import Link from "next/link";
import { GrossList } from "@/components/box-office/GrossList";
import { RunningFilms } from "@/components/box-office/RunningFilms";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { pageMetadata } from "@/lib/seo";
import { cn, formatDate } from "@/lib/utils";
import {
  getBoxOfficeTables,
  getRunningFilms,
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
    description: `${table.title}, led by ${leaders}.`,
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

export default async function BoxOfficePage({ searchParams }: BoxOfficePageProps) {
  const [tables, runningFilms] = await Promise.all([getBoxOfficeTables(), getRunningFilms()]);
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

  return (
    <div className="app-page-shell py-8">
      <div className="mx-auto max-w-[960px]">
        <SectionHeader title="Box Office" />

        <RunningFilms films={runningFilms} />

        <nav
          aria-label="Box office lists"
          className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden"
        >
          {tables.map((item) => (
            <Link
              key={item.view}
              href={tableHref(item, tables)}
              aria-current={item.view === table.view ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition",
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

        {table.summary ? (
          <p className="-mt-1 mb-4 text-sm text-[var(--color-muted-strong)]">{table.summary}</p>
        ) : null}

        <GrossList table={table} />

        <p className="mt-4 text-xs leading-6 text-[var(--color-muted)]">
          Estimates as of {formatDate(table.asOf)}, from{" "}
          <SourceLink href="https://t2blive.com/">T2BLive</SourceLink> first, then{" "}
          <SourceLink href="https://en.wikipedia.org/wiki/List_of_highest-grossing_Telugu_films">
            Wikipedia
          </SourceLink>{" "}
          (CC BY-SA) and <SourceLink href="https://sacnic.com/">Sacnic</SourceLink>. Share is what distributors keep after theatre costs and taxes;
          break-even is how much of their target they earned back. A range means reports differ. 1 Cr (crore) is 10 million rupees.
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
