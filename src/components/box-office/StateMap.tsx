"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import type { BreakdownRow } from "@/services/sacnic";

/** State code → [row, column] on a simplified map of India. */
const TILES: Record<string, [number, number]> = {
  JK: [1, 3],
  PB: [2, 2], HP: [2, 3], UK: [2, 4],
  RJ: [3, 1], HR: [3, 2], DL: [3, 3], UP: [3, 4], BR: [3, 5], AS: [3, 6],
  GJ: [4, 1], MP: [4, 2], CG: [4, 3], JH: [4, 4], WB: [4, 5],
  MH: [5, 2], TG: [5, 3], OD: [5, 4],
  GA: [6, 1], KA: [6, 2], AP: [6, 3],
  KL: [7, 2], TN: [7, 3], PY: [7, 4],
};

const CODES: Record<string, string> = {
  "Jammu and Kashmir": "JK", "Jammu & Kashmir": "JK", Punjab: "PB", "Himachal Pradesh": "HP",
  Uttarakhand: "UK", Rajasthan: "RJ", Haryana: "HR", Delhi: "DL", NCR: "DL",
  "Uttar Pradesh": "UP", Bihar: "BR", Assam: "AS", Gujarat: "GJ", "Madhya Pradesh": "MP",
  Chhattisgarh: "CG", Jharkhand: "JH", "West Bengal": "WB", Maharashtra: "MH", Telangana: "TG",
  Odisha: "OD", Goa: "GA", Karnataka: "KA", "Andhra Pradesh": "AP", Kerala: "KL",
  "Tamil Nadu": "TN", Puducherry: "PY", Pondicherry: "PY",
};

const MODES = [
  { key: "share", label: "Gross" },
  { key: "occupancy", label: "Occupancy" },
] as const;

/** Shades each state by its gross or occupancy; the table beside it has the figures. */
export function StateMap({ rows }: { rows: BreakdownRow[] }) {
  const [mode, setMode] = useState<(typeof MODES)[number]["key"]>("share");
  const byCode = new Map(rows.flatMap((row) => (CODES[row.name] ? [[CODES[row.name], row]] : [])));
  const highest = Math.max(...rows.map((row) => row[mode] ?? 0), 1);

  return (
    <div className="w-full max-w-[280px]">
      <div className="mb-3 inline-flex rounded-full border border-[var(--color-border)] p-0.5" role="group" aria-label="Shade states by">
        {MODES.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              mode === key
                ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                : "text-[var(--color-muted-strong)] hover:text-[var(--color-text)]"
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="grid grid-cols-6 gap-1">
        {Object.entries(TILES).map(([code, [row, column]]) => {
          const state = byCode.get(code) as BreakdownRow | undefined;
          const value = state?.[mode] ?? 0;
          // Square root, so small states stay visible beside Telangana.
          const strength = value ? 0.15 + 0.85 * Math.sqrt(value / highest) : 0;
          return (
            <div
              key={code}
              title={
                state
                  ? `${state.name}: ${state.gross}, ${Math.round(state.occupancy ?? 0)}% occupancy`
                  : undefined
              }
              className={cn(
                "flex aspect-square items-center justify-center rounded-md text-[11px] font-semibold",
                strength > 0.55
                  ? "text-[#17120a]"
                  : strength
                    ? "text-[var(--color-text)]"
                    : "text-[var(--color-muted)]"
              )}
              style={{
                gridRow: row,
                gridColumn: column,
                backgroundColor: strength
                  ? `rgba(226, 184, 122, ${strength})`
                  : "rgba(255, 255, 255, 0.03)",
              }}
            >
              {code}
            </div>
          );
        })}
      </div>
    </div>
  );
}
