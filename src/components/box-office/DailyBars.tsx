import { cn } from "@/lib/utils";

interface DailyBarsProps {
  /** One value per day, from day 1. */
  values: number[];
  className?: string;
  barClassName?: string;
  /** Hover text for a day; no tooltips without it. */
  tooltip?: (value: number, index: number) => string;
}

/** One bar per day, scaled to the best day. */
export function DailyBars({
  values,
  className,
  barClassName = "bg-[var(--color-accent)]",
  tooltip,
}: DailyBarsProps) {
  const highest = Math.max(...values, Number.MIN_VALUE);
  return (
    <div aria-hidden="true" className={cn("flex items-end gap-[2px]", className)}>
      {values.map((value, index) => (
        <div
          key={index}
          className={cn("relative flex h-full min-w-0 flex-1 items-end", tooltip && "group/bar")}
        >
          <div
            className={cn(
              "w-full rounded-t-[3px]",
              barClassName,
              tooltip && "transition-opacity group-hover/bar:opacity-70"
            )}
            style={{ height: `${Math.max(5, (value / highest) * 100)}%` }}
          />
          {tooltip ? (
            <span
              className={cn(
                "pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-bg-deep)] px-2 py-1 text-[11px] text-[var(--color-text)] group-hover/bar:block",
                index < values.length / 2 ? "left-0" : "right-0"
              )}
            >
              {tooltip(value, index)}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
