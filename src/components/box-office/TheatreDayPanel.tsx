"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import type { BreakdownKey, BreakdownRow, TheatreDay } from "@/services/sacnic";
import { StateMap } from "./StateMap";

const TABS: { key: BreakdownKey; label: string; column: string }[] = [
  { key: "cities", label: "Cities", column: "City" },
  { key: "states", label: "States", column: "State" },
  { key: "chains", label: "Chains", column: "Chain" },
  { key: "languages", label: "Languages", column: "Language" },
  { key: "formats", label: "Formats", column: "Format" },
];

const CELL = "whitespace-nowrap py-2 pl-4 text-right tabular-nums";

function pillClass(isActive: boolean): string {
  return cn(
    "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
    isActive
      ? "border-[rgba(194,154,98,0.46)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
      : "border-[var(--color-border)] text-[var(--color-muted-strong)] hover:text-[var(--color-text)]"
  );
}

function BreakdownTable({ rows, column }: { rows: BreakdownRow[]; column: string }) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-[var(--color-muted)]">
          <tr className="border-b border-[rgba(255,255,255,0.08)]">
            <th scope="col" className="py-2 text-left font-medium">{column}</th>
            <th scope="col" className={`${CELL} font-medium`}>Gross</th>
            <th scope="col" className={`${CELL} font-medium`}>Share</th>
            <th scope="col" className={`${CELL} font-medium`}>Tickets</th>
            <th scope="col" className={`${CELL} font-medium`}>Shows</th>
            <th scope="col" className={`${CELL} font-medium`}>Occupancy</th>
          </tr>
        </thead>
        <tbody className="text-[var(--color-muted-strong)]">
          {rows.map((row) => (
            <tr key={row.name} className="border-b border-[rgba(255,255,255,0.05)] last:border-b-0">
              <th scope="row" className="py-2 text-left font-semibold text-[var(--color-text)]">
                {row.name}
              </th>
              <td className={`${CELL} font-semibold text-[var(--color-text)]`}>{row.gross}</td>
              <td className={CELL}>{row.share.toFixed(1)}%</td>
              <td className={CELL}>{row.tickets}</td>
              <td className={CELL}>{row.shows}</td>
              <td className={CELL}>{row.occupancy === null ? "–" : `${Math.round(row.occupancy)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One day in theatres: totals, time of day, and where the tickets sold. */
export function TheatreDayPanel({ days }: { days: TheatreDay[] }) {
  const [dayIndex, setDayIndex] = useState(0);
  const [tab, setTab] = useState<BreakdownKey>("cities");
  const day = days[dayIndex] ?? days[0];
  const tabs = TABS.filter(({ key }) => day.breakdowns[key]?.length);
  const activeTab = tabs.find(({ key }) => key === tab) ?? tabs[0];
  const rows = activeTab ? (day.breakdowns[activeTab.key] ?? []) : [];

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="Day">
          {days.map((item, index) => (
            <button
              key={item.day}
              type="button"
              aria-pressed={item === day}
              onClick={() => setDayIndex(index)}
              className={pillClass(item === day)}
            >
              {item.liveAsOf ? (
                <span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#e07a6e] align-middle" />
              ) : null}
              Day {item.day}
              {item.date ? `, ${item.date}` : ""}
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--color-muted-strong)]">
          {day.liveAsOf
            ? `Still counting: as of ${day.liveAsOf}, not in the totals yet`
            : "Full day"}
        </p>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-x-4 gap-y-4 sm:grid-cols-4 lg:grid-cols-7">
        {day.figures.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-[var(--color-muted-strong)]">{label}</dt>
            <dd className="mt-0.5 font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {day.periods.length ? (
        <>
          <h3 className="mb-3 mt-7 text-sm font-semibold text-[var(--color-text)]">
            Occupancy by time of day
          </h3>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
            {day.periods.map(({ name, hours, occupancy, note }) => (
              <li key={name} className="min-w-0">
                <p className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--color-text)]">{name}</span>
                  <span className="text-[var(--color-muted)]">{hours}</span>
                </p>
                <div
                  aria-hidden="true"
                  className="my-2 h-1.5 overflow-hidden rounded-full bg-[rgba(127,138,168,0.2)]"
                >
                  <div className="h-full rounded-full bg-[#7f8aa8]" style={{ width: `${occupancy}%` }} />
                </div>
                <p className="text-xs text-[var(--color-muted-strong)]">
                  <span className="mr-1.5 block text-sm font-semibold text-[var(--color-text)] sm:inline">
                    {Math.round(occupancy)}%
                  </span>
                  {note}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {activeTab ? (
        <>
          <div
            className="-mx-5 mb-2 mt-7 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label="Break down by"
          >
            {tabs.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === activeTab.key}
                onClick={() => setTab(key)}
                className={pillClass(key === activeTab.key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            className={cn(
              activeTab.key === "states" && "grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-10"
            )}
          >
            <BreakdownTable rows={rows} column={activeTab.column} />
            {activeTab.key === "states" ? (
              <div className="lg:pt-2">
                <StateMap rows={rows} />
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
