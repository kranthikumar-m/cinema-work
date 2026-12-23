import { AREAS, areaTotal, RecoveryBar } from "@/components/box-office/report-parts";
import { cn } from "@/lib/utils";
import { formatCroreExact } from "@/services/box-office";
import type { AreaSplit } from "@/services/t2blive";

interface Row {
  label: string;
  paid: number | null;
  earned: number;
  isDistrict?: boolean;
}

/** Reports may lump India and overseas together in one list but not the other. */
function mergeOutside(areas: AreaSplit): AreaSplit {
  return {
    ...areas,
    restOfIndia: 0,
    overseas: 0,
    elsewhere: areas.restOfIndia + areas.overseas + areas.elsewhere,
  };
}

function buildRows(earned: AreaSplit, paid: AreaSplit | null): Row[] {
  const needsMerge = paid !== null && earned.elsewhere > 0 !== paid.elsewhere > 0;
  const earnedBy = needsMerge ? mergeOutside(earned) : earned;
  const paidBy = needsMerge && paid ? mergeOutside(paid) : paid;

  return AREAS.flatMap(({ key, label }): Row[] => {
    const row = { label, earned: earnedBy[key], paid: paidBy?.[key] || null };
    if (!row.earned && !row.paid) return [];
    if (key !== "andhra" || !earned.districts) return [row];
    return [
      row,
      ...earned.districts.map((district) => ({
        label: district.name,
        earned: district.amount,
        paid: paid?.districts?.find((item) => item.name === district.name)?.amount ?? null,
        isDistrict: true,
      })),
    ];
  });
}

const CELL = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

/** What each area earned and, when known, what distributors had paid for it. */
export function AreaTable({ areas, business }: { areas: AreaSplit; business: AreaSplit | null }) {
  // Business is in share terms, so it can't be set against a gross.
  const paid = areas.basis === "share" ? business : null;
  const rows = buildRows(areas, paid);
  const total = areaTotal(areas);
  const paidTotal = paid ? areaTotal(paid) : null;

  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)]">
      <table className="w-full text-sm">
        <thead className="text-xs text-[var(--color-muted)]">
          <tr className="border-b border-[rgba(255,255,255,0.08)]">
            <th scope="col" className="px-3 py-2.5 text-left font-medium sm:px-4">Area</th>
            {paid ? <th scope="col" className={`${CELL} font-medium`}>Business</th> : null}
            <th scope="col" className={`${CELL} font-medium`}>
              {areas.basis === "share" ? "Share earned" : "Gross"}
            </th>
            <th scope="col" className={`${CELL} font-medium`}>
              {paid ? "Recovered" : "Of total"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, paid: price, earned, isDistrict }) => {
            const percent = paid
              ? price
                ? Math.round((earned / price) * 100)
                : null
              : Math.round((earned / total) * 100);
            return (
              <tr key={label} className="border-b border-[rgba(255,255,255,0.05)] last:border-b-0">
                <th
                  scope="row"
                  className={cn(
                    "px-3 py-2 text-left sm:px-4",
                    isDistrict
                      ? "pl-7 text-xs font-normal text-[var(--color-muted-strong)] sm:pl-9"
                      : "font-semibold text-[var(--color-text)]"
                  )}
                >
                  {label}
                </th>
                {paid ? (
                  <td className={`${CELL} text-[var(--color-muted-strong)]`}>
                    {price ? formatCroreExact(price) : "–"}
                  </td>
                ) : null}
                <td
                  className={cn(
                    CELL,
                    isDistrict
                      ? "text-xs text-[var(--color-muted-strong)]"
                      : "font-semibold text-[var(--color-text)]"
                  )}
                >
                  {formatCroreExact(earned)}
                </td>
                <td className={CELL}>
                  {percent === null ? (
                    "–"
                  ) : (
                    <div className="flex items-center justify-end gap-3">
                      <div className="hidden w-24 sm:block">
                        <RecoveryBar recovery={percent} />
                      </div>
                      <span
                        className={cn(
                          "w-11",
                          paid && percent >= 100
                            ? "text-[#8fd6ac]"
                            : "text-[var(--color-muted-strong)]"
                        )}
                      >
                        {percent}%
                      </span>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-[rgba(255,255,255,0.12)]">
          <tr>
            <th scope="row" className="px-3 py-2.5 text-left font-semibold text-[var(--color-text)] sm:px-4">
              Worldwide
            </th>
            {paidTotal ? (
              <td className={`${CELL} text-[var(--color-text)]`}>{formatCroreExact(paidTotal)}</td>
            ) : null}
            <td className={`${CELL} font-bold text-[var(--color-accent-strong)]`}>
              {formatCroreExact(total)}
            </td>
            <td className={`${CELL} text-[var(--color-text)]`}>
              {paidTotal ? `${Math.round((total / paidTotal) * 100)}%` : "100%"}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
