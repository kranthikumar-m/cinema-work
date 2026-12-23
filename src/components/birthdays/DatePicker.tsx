"use client";

import { useRouter } from "next/navigation";

/** Jumps to any day; browsers show their own calendar for it. */
export function DatePicker({ value }: { value: string }) {
  const router = useRouter();
  return (
    <label className="flex shrink-0 items-center gap-2 text-xs text-[var(--color-muted-strong)]">
      Any day
      <input
        type="date"
        defaultValue={value}
        key={value}
        onChange={(event) => {
          const next = event.target.value;
          // Empty while a date is being typed.
          if (/^2\d{3}-\d{2}-\d{2}$/.test(next)) router.push(`/birthdays?date=${next}`);
        }}
        className="rounded-full border border-[var(--color-border)] bg-transparent px-3 py-1.5 text-sm text-[var(--color-text)] [color-scheme:dark]"
      />
    </label>
  );
}
