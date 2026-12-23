import { getTopRatedTeluguMovies } from "@/services/telugu-movies";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Top Rated Telugu Movies",
  description:
    "The highest rated Telugu movies of all time.",
  path: "/movies/top-rated",
});
export const dynamic = "force-dynamic";

export default async function TopRatedPage() {
  try {
    const movies = await getTopRatedTeluguMovies(30);
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Top Rated Telugu Movies" />
        <MovieGrid movies={movies} />
      </div>
    );
  } catch {
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Top Rated Telugu Movies" />
        <p className="text-gray-400">Unable to load top-rated Telugu movies. Please try again later.</p>
      </div>
    );
  }
}
