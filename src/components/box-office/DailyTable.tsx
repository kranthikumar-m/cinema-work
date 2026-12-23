import { Change } from "@/components/box-office/report-parts";
import { formatCroreExact, type FilmReport } from "@/services/box-office";
import type { SacnicDay } from "@/services/sacnic";

const MAX_DAYS = 42;
const CELL = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

interface DailyTableProps {
  report: FilmReport | null;
  sacnicDays: SacnicDay[];
}

/** Every day's collections: worldwide gross from T2BLive, the rest from Sacnic. */
export function DailyTable({ report, sacnicDays }: DailyTableProps) {
  const gross = report?.dailyGross ?? [];
  const count = Math.min(MAX_DAYS, Math.max(gross.length, sacnicDays.length));
  const hasGross = gross.length > 0;
  const hasSacnic = sacnicDays.length > 0;
  const rows = Array.from({ length: count }, (_, index) => ({
    day: index + 1,
    gross: gross[index] as number | undefined,
    total: gross.slice(0, index + 1).reduce((sum, amount) => sum + amount, 0),
    sacnic: sacnicDays[index] as SacnicDay | undefined,
  }));
  const counted = gross.slice(0, count).reduce((sum, amount) => sum + amount, 0);
  const later = report && hasGross ? report.worldwideGross - counted : 0;

  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)]">
      <table className="w-full text-sm">
        <thead className="text-xs text-[var(--color-muted)]">
          <tr className="border-b border-[rgba(255,255,255,0.08)]">
            <th scope="col" className="sticky left-0 bg-[#141828] px-3 py-2.5 text-left font-medium sm:px-4">
              Day
            </th>
            {hasGross ? (
              <>
                <th scope="col" className={`${CELL} font-medium`}>Worldwide gross</th>
                <th scope="col" className={`${CELL} font-medium`}>Change</th>
                <th scope="col" className={`${CELL} font-medium`}>Total so far</th>
              </>
            ) : null}
            {hasSacnic ? (
              <>
                <th scope="col" className={`${CELL} font-medium`}>India net</th>
                {hasGross ? null : (
                  <th scope="col" className={`${CELL} font-medium`}>Change</th>
                )}
                <th scope="col" className={`${CELL} font-medium`}>Occupancy</th>
                <th scope="col" className={`${CELL} font-medium`}>Shows</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ day, gross: amount, total, sacnic }, index) => (
            <tr key={day} className="border-b border-[rgba(255,255,255,0.05)] last:border-b-0">
              <th
                scope="row"
                className="sticky left-0 whitespace-nowrap bg-[#141828] px-3 py-2 text-left font-semibold text-[var(--color-text)] sm:px-4"
              >
                {day}
                {sacnic?.date ? (
                  <span className="ml-2 text-xs font-normal text-[var(--color-muted)]">
                    {sacnic.date}
                  </span>
                ) : null}
              </th>
              {hasGross ? (
                <>
                  <td className={`${CELL} font-semibold text-[var(--color-text)]`}>
                    {amount !== undefined ? formatCroreExact(amount) : "–"}
                  </td>
                  <td className={`${CELL} text-xs`}>
                    {amount !== undefined ? <Change from={gross[index - 1]} to={amount} /> : null}
                  </td>
                  <td className={`${CELL} text-[var(--color-muted-strong)]`}>
                    {amount !== undefined ? formatCroreExact(total) : "–"}
                  </td>
                </>
              ) : null}
              {hasSacnic ? (
                <>
                  <td className={`${CELL} text-[var(--color-muted-strong)]`}>
                    {sacnic ? formatCroreExact(sacnic.net) : "–"}
                  </td>
                  {hasGross ? null : (
                    <td className={`${CELL} text-xs`}>
                      {sacnic ? <Change from={sacnicDays[index - 1]?.net} to={sacnic.net} /> : null}
                    </td>
                  )}
                  <td className={`${CELL} text-[var(--color-muted-strong)]`}>
                    {sacnic?.occupancy ? `${Math.round(sacnic.occupancy)}%` : "–"}
                  </td>
                  <td className={`${CELL} text-[var(--color-muted-strong)]`}>
                    {sacnic?.shows?.toLocaleString("en-IN") ?? "–"}
                  </td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
        {report && hasGross ? (
          <tfoot className="border-t border-[rgba(255,255,255,0.12)]">
            {later >= 0.05 ? (
              <tr>
                <th scope="row" className="sticky left-0 whitespace-nowrap bg-[#141828] px-3 py-2 text-left text-xs font-normal text-[var(--color-muted-strong)] sm:px-4">
                  Day {gross.length + 1} onwards
                </th>
                <td className={`${CELL} text-[var(--color-muted-strong)]`}>{formatCroreExact(later)}</td>
              </tr>
            ) : null}
            <tr>
              <th scope="row" className="sticky left-0 bg-[#141828] px-3 py-2.5 text-left font-semibold text-[var(--color-text)] sm:px-4">
                Total
              </th>
              <td className={`${CELL} font-bold text-[var(--color-accent-strong)]`}>
                {formatCroreExact(report.worldwideGross)}
              </td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
