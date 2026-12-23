"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Info,
  Music4,
  Play,
  Star,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { VideoPlayerModal } from "@/components/movie/VideoPlayerModal";
import type { HeroSlide } from "@/types/hero";

interface HomeLandingHeroProps {
  slides: HeroSlide[];
  scrollTargetId?: string;
}

const AUTOPLAY_DELAY_MS = 10_000;

function splitTitle(title: string) {
  const words = title.trim().split(/\s+/);

  if (words.length < 2) {
    return { leading: "", accent: title };
  }

  return {
    leading: words.slice(0, -1).join(" "),
    accent: words[words.length - 1],
  };
}

const BUTTON =
  "inline-flex h-[clamp(52px,6vh,68px)] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[18px] px-2 font-[family-name:var(--font-heading)] text-[clamp(0.9rem,1vw,1.05rem)] font-semibold transition sm:flex-none sm:gap-[clamp(0.6rem,0.8vw,0.85rem)] sm:px-[clamp(1.3rem,2vw,2.2rem)]";
const PRIMARY_BUTTON =
  "bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:brightness-105";
const SECONDARY_BUTTON =
  "border border-[var(--color-border)] bg-[rgba(15,19,34,0.42)] text-[var(--color-accent)] hover:border-[rgba(194,154,98,0.32)] hover:bg-[rgba(255,255,255,0.03)]";
// Dropped on the narrowest phones, where three buttons with counts fill the row.
const BUTTON_ICON =
  "h-[clamp(1.05rem,1.3vw,1.25rem)] w-[clamp(1.05rem,1.3vw,1.25rem)] shrink-0 [@media(max-width:379px)]:hidden";

function ButtonLabel({ label, count }: { label: string; count: number | null }) {
  return (
    <span>
      {label}
      {count ? <span className="font-medium opacity-75"> ({count})</span> : null}
    </span>
  );
}

const META_LINK =
  "underline-offset-4 transition hover:text-[var(--color-accent)] hover:underline focus-visible:text-[var(--color-accent)] focus-visible:underline";

function MetaItem({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 sm:min-w-[8.5rem]", className)}>
      <p className="font-[family-name:var(--font-heading)] text-[clamp(0.76rem,0.8vw,0.88rem)] uppercase tracking-[0.16em] text-[var(--color-accent)]">
        {label}
      </p>
      <p className="mt-1.5 text-[clamp(1rem,1vw,1.08rem)] text-[var(--color-text)]">{children}</p>
    </div>
  );
}

/** Names separated by commas, each linking to its own page. */
function LinkedNames({
  items,
  hrefOf,
}: {
  items: { id: number; name: string }[];
  hrefOf: (id: number) => string;
}) {
  return items.map((item, index) => (
    <Fragment key={item.id}>
      {index > 0 ? ", " : null}
      <Link href={hrefOf(item.id)} className={META_LINK}>
        {item.name}
      </Link>
    </Fragment>
  ));
}

const personHref = (id: number) => `/person/${id}`;
const genreHref = (id: number) => `/movies?genre=${id}`;

/**
 * The slide's picture. Without a wide one the poster stands in: filling a phone
 * screen, or shown whole over a blurred copy of itself on wider screens.
 */
function SlidePicture({ slide, priority }: { slide: HeroSlide; priority: boolean }) {
  if (slide.backdropUrl) {
    return (
      <Image
        src={slide.backdropUrl}
        alt=""
        fill
        priority={priority}
        sizes="(min-width: 1280px) calc(100vw - 13rem), 100vw"
        quality={95}
        className="object-cover object-center"
      />
    );
  }
  if (!slide.posterUrl) return null;
  return (
    <Image
      src={slide.posterUrl}
      alt=""
      fill
      priority={priority}
      sizes="100vw"
      className="object-cover object-top md:scale-110 md:object-center md:opacity-60 md:blur-2xl"
    />
  );
}

export function HomeLandingHero({
  slides: heroSlides,
  scrollTargetId = "home-content",
}: HomeLandingHeroProps) {
  const [current, setCurrent] = useState(0);
  const [hasMounted, setHasMounted] = useState(false);
  const [isTrailerOpen, setIsTrailerOpen] = useState(false);
  const router = useRouter();

  useEffect(() => setHasMounted(true), []);

  useEffect(() => {
    if (!heroSlides.length) return;
    if (current >= heroSlides.length) {
      setCurrent(0);
    }
  }, [current, heroSlides.length]);

  const next = useCallback(() => {
    if (heroSlides.length < 2) return;
    setCurrent((value) => (value + 1) % heroSlides.length);
  }, [heroSlides.length]);

  const previous = useCallback(() => {
    if (heroSlides.length < 2) return;
    setCurrent((value) => (value - 1 + heroSlides.length) % heroSlides.length);
  }, [heroSlides.length]);

  const scrollToContent = useCallback(() => {
    const target = document.getElementById(scrollTargetId);

    if (!target) {
      return;
    }

    target.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [scrollTargetId]);

  // Stays put while a trailer plays, or the film behind it would change.
  useEffect(() => {
    if (heroSlides.length < 2 || isTrailerOpen) return;

    const timer = setInterval(() => {
      next();
    }, AUTOPLAY_DELAY_MS);

    return () => clearInterval(timer);
  }, [current, heroSlides.length, isTrailerOpen, next]);

  // Fetches the next film's picture early, so its slide doesn't start out empty.
  const upNext = heroSlides[(current + 1) % Math.max(heroSlides.length, 1)];
  const nextPicture = upNext?.backdropUrl ?? upNext?.posterUrl;
  useEffect(() => {
    if (nextPicture) new window.Image().src = nextPicture;
  }, [nextPicture]);

  if (!heroSlides.length) {
    return null;
  }

  const slide = heroSlides[current] ?? heroSlides[0];
  const { leading, accent } = splitTitle(slide.title);
  const hasRating = typeof slide.rating === "number" && slide.rating > 0;
  const ratingOutOfFive = hasRating
    ? Math.max(0, Math.min(5, (slide.rating as number) / 2))
    : 0;
  const activeStars = hasRating
    ? Math.max(0, Math.min(5, Math.round(ratingOutOfFive)))
    : 0;
  const movieHref = `/movie/${slide.movieId}`;
  const showsPoster = !slide.backdropUrl && slide.posterUrl !== null;

  const pager =
    heroSlides.length > 1 ? (
      <>
        <button
          type="button"
          onClick={previous}
          className="flex h-[clamp(2.75rem,4vw,3.25rem)] w-[clamp(2.75rem,4vw,3.25rem)] items-center justify-center rounded-full border border-[var(--color-border)] bg-[rgba(20,24,39,0.5)] text-[var(--color-text)] backdrop-blur-sm transition hover:border-[rgba(194,154,98,0.32)] hover:text-[var(--color-accent)]"
          aria-label="Previous featured release"
        >
          <ChevronLeft className="h-[clamp(1rem,1.2vw,1.15rem)] w-[clamp(1rem,1.2vw,1.15rem)]" />
        </button>

        <div className="min-w-[70px] text-center font-[family-name:var(--font-heading)] text-[clamp(0.82rem,0.8vw,0.95rem)] uppercase tracking-[0.14em] text-[var(--color-text)]">
          <span className="text-[var(--color-accent)]">{String(current + 1).padStart(2, "0")}</span>
          <span className="mx-2 text-[var(--color-muted)]">/</span>
          <span className="text-[var(--color-muted-strong)]">{String(heroSlides.length).padStart(2, "0")}</span>
        </div>

        <button
          type="button"
          onClick={next}
          className="flex h-[clamp(2.75rem,4vw,3.25rem)] w-[clamp(2.75rem,4vw,3.25rem)] items-center justify-center rounded-full border border-[var(--color-border)] bg-[rgba(20,24,39,0.5)] text-[var(--color-text)] backdrop-blur-sm transition hover:border-[rgba(194,154,98,0.32)] hover:text-[var(--color-accent)]"
          aria-label="Next featured release"
        >
          <ChevronRight className="h-[clamp(1rem,1.2vw,1.15rem)] w-[clamp(1rem,1.2vw,1.15rem)]" />
        </button>
      </>
    ) : null;

  return (
    <>
      <section className="relative min-h-[100dvh] xl:min-h-[calc(100dvh+80px)] overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={slide.movieId}
            className="absolute inset-0 cursor-pointer"
            initial={{ opacity: 0.45, scale: 1.02 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0.18, scale: 0.99 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => router.push(movieHref)}
          >
            <SlidePicture slide={slide} priority={current === 0} />
            <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(22,26,39,0.96)_0%,rgba(22,26,39,0.88)_28%,rgba(22,26,39,0.42)_56%,rgba(22,26,39,0.18)_100%)]" />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(26,30,46,0.18)_0%,rgba(26,30,46,0.1)_36%,rgba(26,30,46,0.94)_100%)]" />
          </motion.div>
        </AnimatePresence>

        {showsPoster && slide.posterUrl ? (
          <Link
            href={movieHref}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute right-[clamp(1.5rem,4vw,5rem)] top-[12%] z-[5] hidden aspect-[2/3] h-[min(58vh,560px)] overflow-hidden rounded-2xl shadow-[0_30px_80px_rgba(6,8,16,0.55)] xl:block"
          >
            <Image src={slide.posterUrl} alt="" fill sizes="380px" className="object-cover" />
          </Link>
        ) : null}

        {pager ? (
          <div className={cn(
              "absolute right-[clamp(1rem,2.8vw,3.5rem)] z-20 hidden -translate-y-1/2 items-center gap-3 xl:flex [@media(min-width:2560px)]:gap-4",
              // Below the poster when one stands on this side.
              showsPoster ? "top-[82%]" : "top-1/2 [@media(max-height:900px)]:top-[46%]"
            )}
          >
            {pager}
          </div>
        ) : null}

        <div className="pointer-events-none absolute inset-x-0 bottom-[clamp(2.8rem,7vh,5.5rem)] z-20 hidden justify-center xl:flex px-[var(--app-page-gutter)]">
          <button
            type="button"
            onClick={scrollToContent}
            aria-label="Scroll to content"
            aria-controls={scrollTargetId}
            className="pointer-events-auto group relative flex h-[38px] w-[24px] items-start justify-center rounded-full border border-[rgba(194,154,98,0.26)] bg-[rgba(11,14,24,0.42)] shadow-[0_18px_40px_rgba(6,8,16,0.18)] backdrop-blur-sm transition hover:border-[rgba(194,154,98,0.42)] hover:bg-[rgba(14,18,31,0.62)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(194,154,98,0.4)] focus-visible:ring-offset-2 focus-visible:ring-offset-[rgba(11,14,24,0.95)]"
          >
            <motion.span
              aria-hidden="true"
              className="mt-2.5 h-2 w-[2px] rounded-full bg-[var(--color-accent)]"
              animate={{ y: [0, 9, 0], opacity: [0.15, 1, 0.15] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            />
            <span className="sr-only">Skip hero and scroll to content</span>
          </button>
        </div>

        <div className="relative z-10 flex min-h-[100dvh] xl:min-h-[calc(100dvh+80px)] items-end px-[var(--app-page-gutter)] pb-10 xl:pb-[clamp(6.75rem,14vh,10.5rem)] pt-[clamp(6rem,10vh,8.5rem)]">
          <div className="relative w-full max-w-[clamp(48rem,54vw,72rem)]">
            <motion.div
              key={`${slide.movieId}-content`}
              // Skipped on first paint, or the text stays hidden until scripts load.
              initial={hasMounted ? { opacity: 0, y: 18 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
              className="flex min-h-[clamp(430px,54vh,620px)] w-full flex-col justify-end [@media(max-height:900px)]:min-h-[470px] [@media(max-height:800px)]:min-h-[430px] [@media(min-width:2560px)]:min-h-[700px]"
            >
              <div className="space-y-[clamp(1.25rem,2.4vh,2.5rem)]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 [@media(max-height:900px)]:gap-x-4">
                  <span className="rounded-full border border-[rgba(194,154,98,0.3)] bg-[rgba(194,154,98,0.12)] px-4 py-2 font-[family-name:var(--font-heading)] text-[0.82rem] font-semibold uppercase tracking-[0.16em] text-[var(--color-accent)]">
                    {slide.isUpcoming ? "Coming soon" : "Latest Telugu release"}
                  </span>

                  <div className="flex items-center gap-1 text-[var(--color-accent)]">
                    {hasRating ? (
                      <>
                        {Array.from({ length: 5 }, (_, index) => (
                          <Star
                            key={index}
                            className={
                              index < activeStars
                                ? "h-4 w-4 fill-current"
                                : "h-4 w-4 text-[rgba(194,154,98,0.32)]"
                            }
                          />
                        ))}
                        <span className="ml-3 text-[clamp(1rem,1vw,1.08rem)] font-semibold text-[var(--color-text)]">
                          {ratingOutOfFive.toFixed(1)} / 5.0
                        </span>
                      </>
                    ) : (
                      <span className="text-[clamp(1rem,1vw,1.08rem)] font-semibold text-[var(--color-muted-strong)]">
                        IMDb: NR
                      </span>
                    )}
                  </div>
                </div>

                <Link href={movieHref} className="block">
                  <h1 className="w-full overflow-hidden text-ellipsis whitespace-nowrap font-[family-name:var(--font-heading)] text-[clamp(2.35rem,4.8vw,5.75rem)] font-extrabold uppercase leading-[0.96] tracking-[-0.05em] text-[#e8ebff] transition hover:text-[var(--color-accent)] [@media(max-height:900px)]:text-[clamp(2.05rem,4.2vw,4.45rem)] [@media(min-width:2560px)]:text-[clamp(3.3rem,4vw,6.4rem)]">
                    {leading ? (
                      <>
                        {leading} <span className="text-[var(--color-accent)]">{accent}</span>
                      </>
                    ) : (
                      <span className="text-[var(--color-accent)]">{accent}</span>
                    )}
                  </h1>
                </Link>

                <div className="grid grid-cols-2 items-start gap-x-6 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-[clamp(1.5rem,2.6vw,3rem)] sm:gap-y-5">
                  <MetaItem label={slide.isUpcoming ? "Releases" : "Release date"}>
                    {slide.releaseLabel}
                  </MetaItem>
                  {slide.genres.length ? (
                    <MetaItem label="Genres">
                      <LinkedNames items={slide.genres} hrefOf={genreHref} />
                    </MetaItem>
                  ) : null}
                  {slide.director ? (
                    <MetaItem label="Director">
                      <LinkedNames items={[slide.director]} hrefOf={personHref} />
                    </MetaItem>
                  ) : null}
                  {slide.cast.length ? (
                    <MetaItem label="Cast" className="col-span-2">
                      <LinkedNames items={slide.cast} hrefOf={personHref} />
                    </MetaItem>
                  ) : null}
                </div>

                {slide.overview ? (
                  <p className="line-clamp-3 max-w-[min(55rem,95%)] max-sm:[@media(max-height:700px)]:line-clamp-2 text-[clamp(1rem,1vw,1.12rem)] leading-[1.75] text-[#d8ddee] sm:line-clamp-4 [@media(max-height:900px)]:leading-[1.6] [@media(min-width:2560px)]:max-w-[58rem] [@media(min-width:2560px)]:text-[1.16rem]">
                    {slide.overview}
                  </p>
                ) : null}
              </div>

              <div className="mt-auto flex gap-2 pt-[clamp(1.25rem,3.6vh,2.75rem)] sm:gap-4">
                {slide.trailers.length ? (
                  <button
                    type="button"
                    onClick={() => setIsTrailerOpen(true)}
                    className={cn(BUTTON, PRIMARY_BUTTON)}
                  >
                    <Play className={cn(BUTTON_ICON, "fill-current")} />
                    <ButtonLabel label="Trailers" count={slide.trailers.length} />
                  </button>
                ) : (
                  <Link href={movieHref} className={cn(BUTTON, PRIMARY_BUTTON)}>
                    <Info className={BUTTON_ICON} />
                    Details
                  </Link>
                )}
                {slide.songCount !== 0 ? (
                  <Link href={slide.songsHref} className={cn(BUTTON, SECONDARY_BUTTON)}>
                    <Music4 className={BUTTON_ICON} />
                    <ButtonLabel label="Audio" count={slide.songCount} />
                  </Link>
                ) : null}
                {slide.imageCount > 0 ? (
                  <Link href={`${movieHref}#gallery`} className={cn(BUTTON, SECONDARY_BUTTON)}>
                    <ImageIcon className={BUTTON_ICON} />
                    <ButtonLabel label="Images" count={slide.imageCount} />
                  </Link>
                ) : null}
              </div>

              {/* Below xl the text spans the hero, so the pager sits under it. */}
              {pager ? (
                <div className="mt-5 flex items-center justify-center gap-3 sm:justify-start xl:hidden">
                  {pager}
                </div>
              ) : null}
            </motion.div>
          </div>
        </div>
      </section>

      <VideoPlayerModal
        videoKey={isTrailerOpen ? (slide.trailers[0]?.key ?? null) : null}
        title={slide.title}
        videos={slide.trailers}
        onClose={() => setIsTrailerOpen(false)}
      />
    </>
  );
}
