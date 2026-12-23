import { getPopularTeluguMovies } from "@/services/telugu-movies";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Popular Telugu Movies",
  description:
    "The most popular Telugu movies, with trailers, songs, cast and reviews.",
  path: "/movies/popular",
});
export const dynamic = "force-dynamic";

export default async function PopularPage() {
  try {
    const movies = await getPopularTeluguMovies(30);
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Popular Telugu Movies" />
        <MovieGrid movies={movies} />
      </div>
    );
  } catch {
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Popular Telugu Movies" />
        <p className="text-gray-400">Unable to load popular Telugu movies. Please try again later.</p>
      </div>
    );
  }
}
