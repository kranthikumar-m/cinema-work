import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getMovieCredits } from "@/services/tmdb";
import { getMovieDetailsWithFallback } from "@/services/telugu-movies";
import { getMovieMusic } from "@/services/movie-music";
import { movieShareImage, pageMetadata } from "@/lib/seo";
import { getMoviePosterUrl } from "@/lib/utils";
import { MusicPlayerClient } from "./client";

export const dynamic = "force-dynamic";

interface Props {
  params: { id: string };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    const movie = await getMovieDetailsWithFallback(Number(params.id));
    return pageMetadata({
      title: `${movie.title} Songs and Lyrics`,
      description: `Listen to the songs of ${movie.title}, with lyrics, singers and videos.`,
      path: `/music/${params.id}`,
      image: movieShareImage(movie),
    });
  } catch {
    return { title: "Songs" };
  }
}

export default async function MusicPlayerPage({ params }: Props) {
  const id = Number(params.id);
  if (Number.isNaN(id)) notFound();

  let movieTitle: string;
  let albumImage: string;
  let cast: string[];
  let music;

  try {
    const [movie, credits] = await Promise.all([
      getMovieDetailsWithFallback(id),
      getMovieCredits(id).catch(() => ({ cast: [], crew: [] })),
    ]);
    movieTitle = movie.title;
    cast = (credits.cast ?? []).slice(0, 6).map((member) => member.name);
    music = await getMovieMusic(
      id,
      movie.title,
      movie.release_date || null,
      movie.original_language === "te"
    );
    albumImage = music.album?.imageUrl ?? getMoviePosterUrl(movie, "w500");
  } catch {
    notFound();
  }

  return (
    <MusicPlayerClient
      movieId={id}
      movieTitle={movieTitle}
      albumImage={albumImage}
      album={music.album}
      songs={music.songs}
      cast={cast}
    />
  );
}
