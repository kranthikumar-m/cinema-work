import Image from "next/image";
import Link from "next/link";
import { IndianRupee } from "lucide-react";
import { formatDate, getImageUrl } from "@/lib/utils";
import { WidgetEmpty, WidgetShell } from "@/components/home/widgets/WidgetShell";
import type { BoxOfficeTable } from "@/services/box-office";

interface BoxOfficeWidgetProps {
  /** The most recent year with figures. */
  table: BoxOfficeTable | null;
}

const ROWS = 5;

/** This year's highest-grossing films worldwide. */
export function BoxOfficeWidget({ table }: BoxOfficeWidgetProps) {
  const entries = table?.entries.slice(0, ROWS) ?? [];
  return (
    <WidgetShell
      title="Box Office"
      icon={IndianRupee}
      note={table ? `${table.label} worldwide` : undefined}
      href="/box-office"
    >
      {entries.length ? (
        <ul className="space-y-2">
          {entries.map((entry) => (
            <li key={`${entry.title}-${entry.year}`}>
              <Link
                href={entry.movieId ? `/movie/${entry.movieId}` : "/box-office"}
                className="group flex items-center gap-3"
              >
                <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded-md bg-[var(--color-bg-deep)]">
                  {entry.posterPath && (
                    <Image
                      src={getImageUrl(entry.posterPath, "w200")}
                      alt={entry.title}
                      fill
                      sizes="40px"
                      className="object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)]">
                    {entry.title}
                  </p>
                  <p className="text-xs text-[var(--color-muted-strong)]">
                    {entry.releaseDate ? formatDate(entry.releaseDate) : entry.year}
                  </p>
                </div>
                <span className="shrink-0 font-[family-name:var(--font-heading)] text-sm font-bold tabular-nums text-[var(--color-accent-strong)]">
                  {entry.gross}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <WidgetEmpty>No box office figures yet.</WidgetEmpty>
      )}
      <p className="mt-3 text-[10px] text-[var(--color-muted)]">Estimates from trade reports, via Wikipedia and our editors.</p>
    </WidgetShell>
  );
}
