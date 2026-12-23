import { getUpcomingTeluguMovies } from "@/services/telugu-movies";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Upcoming Telugu Movies",
  description:
    "Upcoming Telugu movies with release dates, trailers and cast.",
  path: "/movies/upcoming",
});
export const dynamic = "force-dynamic";

export default async function UpcomingPage() {
  try {
    const movies = await getUpcomingTeluguMovies(30);
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Upcoming Telugu Movies" />
        <MovieGrid movies={movies} />
      </div>
    );
  } catch {
    return (
      <div className="app-page-shell py-8">
        <SectionHeader title="Upcoming Telugu Movies" />
        <p className="text-gray-400">Unable to load upcoming Telugu movies. Please try again later.</p>
      </div>
    );
  }
}
