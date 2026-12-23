import Image from "next/image";
import { ExternalLink, Play } from "lucide-react";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { formatDate, getImageUrl } from "@/lib/utils";
import type { OttProvider } from "@/services/telugu-ott";

export interface WatchRegion {
  code: string;
  label: string;
  /** TMDB's list of services for this film, used when no direct link is known. */
  optionsUrl: string | null;
  providers: OttProvider[];
}

function ProviderTile({
  provider,
  optionsUrl,
  todayIso,
}: {
  provider: OttProvider;
  optionsUrl: string | null;
  todayIso: string;
}) {
  const startsLater = Boolean(provider.date && provider.date > todayIso);
  const href = provider.watchUrl ?? optionsUrl;
  const isDirect = Boolean(provider.watchUrl) && !startsLater;
  const note = startsLater
    ? `From ${formatDate(provider.date as string)}`
    : isDirect
      ? "Watch now"
      : href
        ? "See options"
        : null;

  const content = (
    <>
      {provider.logoPath ? (
        <Image
          src={getImageUrl(provider.logoPath, "w200")}
          alt=""
          width={40}
          height={40}
          className="shrink-0 rounded-lg"
          unoptimized
        />
      ) : null}
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--color-text)]">
          {provider.name}
        </span>
        {note ? (
          <span
            className={`mt-0.5 flex items-center gap-1 text-xs ${
              isDirect ? "text-[var(--color-accent)]" : "text-[var(--color-muted-strong)]"
            }`}
          >
            {note}
            {isDirect ? (
              <Play className="h-3 w-3 fill-current" />
            ) : href ? (
              <ExternalLink className="h-3 w-3" />
            ) : null}
          </span>
        ) : null}
      </span>
    </>
  );
  const className =
    "flex min-h-[60px] items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.5)] px-3.5 py-2.5";

  if (!href) return <div className={className}>{content}</div>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${className} transition hover:border-[rgba(194,154,98,0.46)] hover:bg-[rgba(255,255,255,0.03)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]`}
    >
      {content}
    </a>
  );
}

/** Streaming services by region, each linking to the film where possible. */
export function WhereToWatch({
  regions,
  todayIso,
}: {
  regions: WatchRegion[];
  todayIso: string;
}) {
  if (!regions.length) return null;

  return (
    <section id="watch" className="mt-12 scroll-mt-[112px] lg:scroll-mt-6">
      <SectionHeader title="Where to Watch" />
      <div className="space-y-5">
        {regions.map((region) => (
          <div key={region.code}>
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-accent)]">
              {region.label}
            </p>
            <div className="grid gap-3 sm:flex sm:flex-wrap">
              {region.providers.map((provider) => (
                <ProviderTile
                  key={provider.name}
                  provider={provider}
                  optionsUrl={region.optionsUrl}
                  todayIso={todayIso}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-[var(--color-muted)]">
        Streaming data from JustWatch, via TMDB, and the 123telugu OTT tracker.
      </p>
    </section>
  );
}
