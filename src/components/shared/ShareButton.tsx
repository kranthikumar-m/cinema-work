"use client";

import { useEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Facebook, Link2, MessageCircle, Send, Share2, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ShareButtonProps {
  /** Page address on this site, such as `/movie/123`. */
  path: string;
  /** Goes before the link, such as "Dada (2026)". */
  text: string;
  className?: string;
}

function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function shareTargets(text: string, url: string): { name: string; href: string; icon: ReactNode }[] {
  const t = encodeURIComponent(text);
  const u = encodeURIComponent(url);
  const icon = "h-5 w-5";
  return [
    {
      name: "WhatsApp",
      href: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
      icon: <MessageCircle className={icon} />,
    },
    {
      name: "Telegram",
      href: `https://t.me/share/url?url=${u}&text=${t}`,
      icon: <Send className={icon} />,
    },
    {
      name: "X",
      href: `https://twitter.com/intent/tweet?text=${t}&url=${u}`,
      icon: <XLogo className="h-[18px] w-[18px]" />,
    },
    {
      name: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
      icon: <Facebook className={icon} />,
    },
  ];
}

async function copyText(input: HTMLInputElement, value: string): Promise<boolean> {
  // Browsers only offer the clipboard on https pages; the old way covers the rest.
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      /* fall through */
    }
  }
  input.select();
  return document.execCommand("copy");
}

/** Opens the phone's share sheet, or a list of apps where there isn't one. */
export function ShareButton({ path, text, className }: ShareButtonProps) {
  const [url, setUrl] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = setTimeout(() => setCopyState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [copyState]);

  function openShare() {
    const link = `${window.location.origin}${path}`;
    // Computers have a share sheet too, but few people have apps set up in it.
    const isPhone = window.matchMedia("(pointer: coarse)").matches;
    if (isPhone && navigator.share) {
      navigator.share({ title: text, text, url: link }).catch(() => undefined);
      return;
    }
    setUrl(link);
    setCopyState("idle");
    setIsOpen(true);
  }

  return (
    <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
      <button
        type="button"
        onClick={openShare}
        className={cn("inline-flex items-center justify-center gap-2 transition-colors", className)}
      >
        <Share2 className="h-4 w-4" />
        Share
      </button>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[81] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 shadow-[0_30px_80px_rgba(5,8,18,0.6)]"
        >
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
              Share {text}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-muted-strong)] transition-colors hover:text-[var(--color-text)]"
            >
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <ul className="mt-5 grid grid-cols-4 gap-2">
            {shareTargets(text, url).map((target) => (
              <li key={target.name}>
                <a
                  href={target.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col items-center gap-2 text-xs text-[var(--color-muted-strong)] hover:text-[var(--color-text)]"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border)] text-[var(--color-accent)] transition-colors group-hover:border-[var(--color-accent)] group-hover:bg-[var(--color-accent-soft)]">
                    {target.icon}
                  </span>
                  {target.name}
                </a>
              </li>
            ))}
          </ul>

          <form
            className="mt-6 flex gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              const input = event.currentTarget.elements.namedItem("link") as HTMLInputElement;
              setCopyState((await copyText(input, url)) ? "copied" : "failed");
            }}
          >
            <input
              name="link"
              readOnly
              value={url}
              aria-label="Link"
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-deep)] px-3 text-sm text-[var(--color-muted-strong)]"
            />
            <button
              type="submit"
              className="inline-flex h-10 w-28 shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] text-sm font-semibold text-[var(--color-accent-contrast)] transition hover:brightness-105"
            >
              {copyState === "copied" ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
              {copyState === "copied" ? "Copied" : "Copy link"}
            </button>
          </form>
          <p role="status" className="sr-only">
            {copyState === "copied" ? "Link copied" : ""}
          </p>
          {copyState === "failed" ? (
            <p className="mt-2 text-xs text-[var(--color-muted-strong)]">
              Your browser blocked copying. Select the link above and copy it.
            </p>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
