import type { VideoPlayerItem } from "@/components/movie/VideoPlayerModal";

interface Linked {
  id: number;
  name: string;
}

/** One film in the home page carousel. Empty lists and nulls are not shown. */
export interface HeroSlide {
  movieId: number;
  title: string;
  isUpcoming: boolean;
  releaseLabel: string;
  /** A wide picture, or null when only the poster is available. */
  backdropUrl: string | null;
  posterUrl: string | null;
  overview: string | null;
  /** IMDb rating (0–10). */
  rating: number | null;
  genres: Linked[];
  director: Linked | null;
  cast: Linked[];
  /** Trailers and teasers, best first; they play in a popup. */
  trailers: VideoPlayerItem[];
  /** Null when the songs couldn't be checked in time. */
  songCount: number | null;
  songsHref: string;
  imageCount: number;
}
