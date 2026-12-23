"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDate } from "@/lib/utils";
import type { PollDraft, QuizDraft } from "@/services/question-drafts";

type Draft = QuizDraft | PollDraft;

interface AdminQuestionSuggestionsProps {
  kind: "quiz" | "polls";
  onApproved: () => Promise<void>;
}

const isQuiz = (draft: Draft): draft is QuizDraft => "correctIndex" in draft;

const newSeed = () => Math.floor(Math.random() * 1_000_000_000) + 1;

/** The same quiz wording can come with different films, so options count too. */
const keyOf = (draft: Draft) => `${draft.question}|${draft.options.join("|")}`;

async function publish(kind: "quiz" | "polls", draft: Draft): Promise<void> {
  const response = await fetch(`/api/admin/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || "Could not publish.");
  }
}

function details(draft: Draft): string {
  if (isQuiz(draft)) return `${draft.category}. Answer from: ${draft.source}`;
  return draft.closesOn ? `Closes by itself on ${formatDate(draft.closesOn)}` : "Stays open";
}

/** Questions written from the site's own data, published only once approved. */
export function AdminQuestionSuggestions({ kind, onApproved }: AdminQuestionSuggestionsProps) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [seed, setSeed] = useState(newSeed);
  const [isLoading, setIsLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/admin/suggestions?kind=${kind}&seed=${seed}`);
      const body = (await response.json()) as { drafts?: Draft[]; error?: string };
      if (!response.ok) throw new Error(body.error);
      setDrafts(body.drafts ?? []);
    } catch (cause) {
      const text = cause instanceof Error && cause.message ? cause.message : "Could not load suggestions.";
      setMessage({ text, isError: true });
    } finally {
      setIsLoading(false);
    }
  }, [kind, seed]);

  useEffect(() => {
    void load();
  }, [load]);

  function drop(draft: Draft) {
    setDrafts((list) => list.filter((item) => keyOf(item) !== keyOf(draft)));
  }

  async function approve(chosen: Draft[]) {
    setIsPublishing(true);
    setMessage(null);
    let published = 0;
    try {
      // Newest shows first on the site, so the top suggestion goes in last.
      for (const draft of [...chosen].reverse()) {
        await publish(kind, draft);
        drop(draft);
        published += 1;
      }
      setMessage({ text: `Published ${published}.`, isError: false });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Could not publish.";
      setMessage({ text: published ? `Published ${published}, then stopped: ${reason}` : reason, isError: true });
    } finally {
      setIsPublishing(false);
      await onApproved();
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-[rgba(194,154,98,0.3)] bg-[rgba(194,154,98,0.05)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-heading)] text-base font-bold text-[var(--color-text)]">
            Suggestions
          </h3>
          <p className="text-xs text-[var(--color-muted-strong)]">
            Written from the site&apos;s own data. Nothing shows to visitors until you approve it.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isLoading || isPublishing}
            onClick={() => {
              setMessage(null);
              setSeed(newSeed());
            }}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" /> Show others
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!drafts.length || isLoading || isPublishing}
            onClick={() => approve(drafts)}
          >
            {isPublishing ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Check className="mr-1.5 h-4 w-4" />
            )}
            Approve all {drafts.length || ""}
          </Button>
        </div>
      </div>

      {message && (
        <p
          role="status"
          className={cn("mt-3 text-sm", message.isError ? "text-red-400" : "text-emerald-400")}
        >
          {message.text}
        </p>
      )}
      {isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-[var(--color-muted-strong)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Writing questions…
        </p>
      ) : (
        <ul className="mt-3 grid gap-2 lg:grid-cols-2">
          {drafts.map((draft) => (
            <li
              key={keyOf(draft)}
              className="flex items-start justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--color-text)]">{draft.question}</p>
                <ul className="mt-1.5 space-y-0.5 text-xs text-[var(--color-muted-strong)]">
                  {draft.options.map((option, index) => {
                    const isAnswer = isQuiz(draft) && index === draft.correctIndex;
                    return (
                      <li key={option} className={isAnswer ? "font-semibold text-emerald-400" : undefined}>
                        {isAnswer ? "✓ " : "· "}
                        {option}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1.5 text-[11px] text-[var(--color-muted)]">{details(draft)}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => approve([draft])}
                  className="rounded-full border border-[rgba(194,154,98,0.46)] px-3 py-1 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => drop(draft)}
                  aria-label={`Skip: ${draft.question}`}
                  className="rounded-full p-1.5 text-[var(--color-muted)] hover:text-[var(--color-text)] disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
          {!drafts.length && (
            <li className="text-sm text-[var(--color-muted)]">
              Nothing left here. Press &quot;Show others&quot; for more.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
