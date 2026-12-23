import { cn } from "@/lib/utils";

const GOOD = /hit|blockbuster/i;
const BAD = /flop|disaster/i;

function verdictClass(verdict: string): string {
  if (BAD.test(verdict)) return "bg-[rgba(224,122,110,0.14)] text-[#f0a8a0]";
  if (GOOD.test(verdict)) return "bg-[rgba(95,190,135,0.14)] text-[#8fd6ac]";
  return "bg-[rgba(255,255,255,0.07)] text-[var(--color-muted-strong)]";
}

export function VerdictBadge({ verdict, className }: { verdict: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-4",
        verdictClass(verdict),
        className
      )}
    >
      {verdict}
    </span>
  );
}
