import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";
import {
  getLatestTeluguReleases,
  getPopularTeluguMovies,
  getTeluguMoviesOnline,
  getTopRatedTeluguMovies,
  getUpcomingTeluguMovies,
} from "@/services/telugu-movies";
import { getTeluguPeople, type TeluguPersonSummary } from "@/services/telugu-people";
import type { Movie } from "@/types/tmdb";

// Built on request from data the pages already cache, not during deployment.
export const dynamic = "force-dynamic";

const MOVIES_PER_LIST = 500;

const SECTIONS: { path: string; changeFrequency: "daily" | "hourly" | "monthly"; priority: number }[] = [
  { path: "/", changeFrequency: "hourly", priority: 1 },
  { path: "/movies", changeFrequency: "daily", priority: 0.9 },
  { path: "/movies?view=popular", changeFrequency: "daily", priority: 0.8 },
  { path: "/movies?view=upcoming", changeFrequency: "daily", priority: 0.8 },
  { path: "/movies?view=online", changeFrequency: "daily", priority: 0.8 },
  { path: "/movies/top-rated", changeFrequency: "daily", priority: 0.6 },
  { path: "/box-office", changeFrequency: "daily", priority: 0.8 },
  { path: "/box-office?view=all-time", changeFrequency: "daily", priority: 0.7 },
  { path: "/box-office?view=hits-flops", changeFrequency: "daily", priority: 0.7 },
  { path: "/birthdays", changeFrequency: "daily", priority: 0.7 },
  { path: "/people", changeFrequency: "daily", priority: 0.7 },
  { path: "/music", changeFrequency: "daily", priority: 0.7 },
  { path: "/photos", changeFrequency: "daily", priority: 0.7 },
  { path: "/videos", changeFrequency: "daily", priority: 0.7 },
  { path: "/news", changeFrequency: "hourly", priority: 0.8 },
  { path: "/reviews", changeFrequency: "daily", priority: 0.7 },
  { path: "/interviews", changeFrequency: "daily", priority: 0.6 },
  { path: "/features", changeFrequency: "daily", priority: 0.6 },
  { path: "/about", changeFrequency: "monthly", priority: 0.4 },
  { path: "/privacy", changeFrequency: "monthly", priority: 0.2 },
  { path: "/terms", changeFrequency: "monthly", priority: 0.2 },
  { path: "/cookies", changeFrequency: "monthly", priority: 0.2 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const noMovies = () => [] as Movie[];
  const [latest, upcoming, online, popular, topRated, people] = await Promise.all([
    getLatestTeluguReleases(MOVIES_PER_LIST).catch(noMovies),
    getUpcomingTeluguMovies(MOVIES_PER_LIST).catch(noMovies),
    getTeluguMoviesOnline().catch(noMovies),
    getPopularTeluguMovies().catch(noMovies),
    getTopRatedTeluguMovies().catch(noMovies),
    getTeluguPeople()
      .then((roster) => Object.values(roster).flat())
      .catch(() => [] as TeluguPersonSummary[]),
  ]);

  const movieIds = new Set(
    [...latest, ...upcoming, ...online, ...popular, ...topRated].map((movie) => movie.id)
  );
  // Profiles without a photo are usually near-empty pages.
  const personIds = new Set(
    people.filter((person) => person.profile_path).map((person) => person.id)
  );

  return [
    ...SECTIONS.map(({ path, ...rest }) => ({ url: absoluteUrl(path), ...rest })),
    ...Array.from(movieIds, (id) => ({
      url: absoluteUrl(`/movie/${id}`),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...Array.from(personIds, (id) => ({
      url: absoluteUrl(`/person/${id}`),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];
}
