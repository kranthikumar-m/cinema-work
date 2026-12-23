import type { Metadata } from "next";
import { env } from "@/lib/env";
import { formatDate, getImageUrl } from "@/lib/utils";
import type { MovieDetails } from "@/types/tmdb";

export const SITE_NAME = "Telugu Cinema Updates";
export const SITE_DESCRIPTION =
  "Telugu movie news, trailers, songs, reviews, box office, OTT releases and release dates, updated every day.";

const DESCRIPTION_MAX_LENGTH = 160;

export interface ShareImage {
  url: string;
  width: number;
  height: number;
  alt: string;
}

const DEFAULT_SHARE_IMAGE: ShareImage = {
  url: "/share-image.jpg",
  width: 1200,
  height: 630,
  alt: SITE_NAME,
};

/** Trims to a length search results and chat previews show in full. */
export function summarize(text: string | null | undefined): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= DESCRIPTION_MAX_LENGTH) return clean;
  const cut = clean.slice(0, DESCRIPTION_MAX_LENGTH - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:.–—-]+$/, "")}…`;
}

export function absoluteUrl(path: string): string {
  return new URL(path, env.NEXT_PUBLIC_SITE_URL).toString();
}

/** A film's wide artwork, else its poster. Kept small so chat apps load it. */
export function movieShareImage(
  movie: Pick<MovieDetails, "title" | "backdrop_path" | "poster_path">,
  customBackdropUrl: string | null = null
): ShareImage | null {
  const alt = movie.title;
  if (movie.backdrop_path) {
    return { url: getImageUrl(movie.backdrop_path, "w780"), width: 780, height: 439, alt };
  }
  if (customBackdropUrl) return { url: customBackdropUrl, width: 1280, height: 720, alt };
  if (movie.poster_path) {
    return { url: getImageUrl(movie.poster_path, "w500"), width: 500, height: 750, alt };
  }
  return null;
}

/** e.g. "Telugu Action, Drama film, 23 Sep 2026. In 1980s Secunderabad…" */
export function movieDescription(
  movie: Pick<MovieDetails, "title" | "overview" | "genres" | "original_language">,
  releaseDate: string
): string {
  const genres = (movie.genres ?? []).slice(0, 2).map((genre) => genre.name).join(", ");
  const kind = [movie.original_language === "te" ? "Telugu" : "", genres, "film"]
    .filter(Boolean)
    .join(" ");
  const facts = releaseDate ? `${kind}, ${formatDate(releaseDate)}` : kind;
  const rest =
    movie.overview?.trim() || `Trailer, songs, cast, photos and reviews of ${movie.title}.`;
  return `${facts.charAt(0).toUpperCase()}${facts.slice(1)}. ${rest}`;
}

interface PageMetadataInput {
  /** Without the site name; the root layout appends it to the browser title. */
  title: string;
  description: string;
  path: string;
  image?: ShareImage | null;
  type?: "website" | "video.movie" | "profile";
}

/** Title, description, canonical URL and share preview for a public page. */
export function pageMetadata({
  title,
  description,
  path,
  image,
  type = "website",
}: PageMetadataInput): Metadata {
  const summary = summarize(description);
  const shareImage = image ?? DEFAULT_SHARE_IMAGE;
  const isLandscape = shareImage.width > shareImage.height;

  return {
    title,
    description: summary,
    alternates: { canonical: path },
    openGraph: {
      title,
      description: summary,
      url: path,
      siteName: SITE_NAME,
      locale: "en_IN",
      type,
      images: [shareImage],
    },
    twitter: {
      card: isLandscape ? "summary_large_image" : "summary",
      title,
      description: summary,
      images: [{ url: shareImage.url, alt: shareImage.alt }],
    },
  };
}

/** For sign-in, account and admin pages, which don't belong in search results. */
export function privatePageMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: false } };
}

/** Serializes structured data safely for an inline script tag. */
export function jsonLdScript(data: Record<string, unknown>) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}
