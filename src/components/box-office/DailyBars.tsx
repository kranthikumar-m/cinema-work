import { cn } from "@/lib/utils";
import { formatCrore } from "@/services/box-office";

interface DailyBarsProps {
  dailyGross: number[];
  className?: string;
  /** Show each day's figure on hover. */
  withTooltips?: boolean;
}

/** One bar per day, scaled to the best day. */
export function DailyBars({ dailyGross, className, withTooltips = false }: DailyBarsProps) {
  const highest = Math.max(...dailyGross);
  return (
    <div aria-hidden="true" className={cn("flex items-end gap-[2px]", className)}>
      {dailyGross.map((gross, index) => (
        <div
          key={index}
          className={cn("relative flex h-full min-w-0 flex-1 items-end", withTooltips && "group/bar")}
        >
          <div
            className={cn(
              "w-full rounded-t-[3px] bg-[var(--color-accent)]",
              withTooltips && "transition-opacity group-hover/bar:opacity-70"
            )}
            style={{ height: `${Math.max(5, (gross / highest) * 100)}%` }}
          />
          {withTooltips ? (
            <span
              className={cn(
                "pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-bg-deep)] px-2 py-1 text-[11px] text-[var(--color-text)] group-hover/bar:block",
                index < dailyGross.length / 2 ? "left-0" : "right-0"
              )}
            >
              Day {index + 1}: {formatCrore(gross)}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
