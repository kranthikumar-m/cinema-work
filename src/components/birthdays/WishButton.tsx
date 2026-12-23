"use client";

import { useState } from "react";
import { Cake, Check, Share2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface WishButtonProps {
  personId: number;
  name: string;
  initialCount: number;
  initialHasWished: boolean;
  /** True the day after, for a late wish. */
  isBelated: boolean;
}

function wishesLabel(count: number): string {
  return `${count.toLocaleString("en-IN")} ${count === 1 ? "wish" : "wishes"}`;
}

/** Sends a birthday wish, then offers to share it. */
export function WishButton({
  personId,
  name,
  initialCount,
  initialHasWished,
  isBelated,
}: WishButtonProps) {
  const [count, setCount] = useState(initialCount);
  const [hasWished, setHasWished] = useState(initialHasWished);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendWish() {
    setIsSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/birthdays/${personId}/wish`, { method: "POST" });
      const body = (await response.json()) as { count?: number; error?: string };
      if (!response.ok) throw new Error(body.error);
      setCount(body.count ?? count + 1);
      setHasWished(true);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(message || "Your wish couldn't be sent. Please try again.");
    } finally {
      setIsSending(false);
    }
  }

  async function shareWish() {
    const text = `${isBelated ? "Belated happy birthday" : "Happy birthday"}, ${name}!`;
    const url = `${window.location.origin}/person/${personId}`;
    if (navigator.share) {
      // Rejects when the visitor closes the sheet, which isn't an error.
      await navigator.share({ text, url }).catch(() => undefined);
      return;
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={hasWished ? shareWish : sendWish}
        disabled={isSending}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60",
          hasWished
            ? "border border-[rgba(194,154,98,0.46)] text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
            : "bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-strong)]"
        )}
      >
        {hasWished ? (
          <>
            <Share2 className="h-4 w-4" />
            Share your wish
          </>
        ) : (
          <>
            <Cake className="h-4 w-4" />
            {isSending ? "Sending…" : isBelated ? "Wish belatedly" : "Wish"}
          </>
        )}
      </button>
      <p role="status" className="mt-1.5 min-h-4 text-center text-[11px] text-[var(--color-muted-strong)]">
        {error ? (
          <span className="text-[#f0a8a0]">{error}</span>
        ) : hasWished ? (
          <>
            <Check className="mr-1 inline h-3 w-3 text-[#8fd6ac]" />
            Wished, {wishesLabel(count)} so far
          </>
        ) : count > 0 ? (
          wishesLabel(count)
        ) : null}
      </p>
    </div>
  );
}
