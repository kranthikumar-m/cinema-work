import {
  getLatestTeluguReleases,
  getPopularTeluguMovies,
  getTopRatedTeluguMovies,
  getUpcomingTeluguMovies,
} from "@/services/telugu-movies";
import { getManuallyAddedMovies, mergeUnique } from "@/services/manual-movies";
import { attachImdbRatings } from "@/services/omdb";
import { getHeroSlides } from "@/services/home-hero";
import { HomeLandingHero } from "@/components/home/HomeLandingHero";
import { FeedStream } from "@/components/feed/FeedStream";
import { ReleasesWidget } from "@/components/home/widgets/ReleasesWidget";
import { OttWidget } from "@/components/home/widgets/OttWidget";
import { BirthdaysWidget } from "@/components/home/widgets/BirthdaysWidget";
import { CriticVerdictWidget } from "@/components/home/widgets/CriticVerdictWidget";
import { PollWidget } from "@/components/home/widgets/PollWidget";
import { QuizWidget } from "@/components/home/widgets/QuizWidget";
import { BoxOfficeWidget } from "@/components/home/widgets/BoxOfficeWidget";
import { getBoxOfficeTables, type BoxOfficeTable } from "@/services/box-office";
import { getPollViews, getQuizViews, type PollView, type QuizView } from "@/services/community";
import { getCurrentUser } from "@/lib/auth";
import { peekVoterKey } from "@/lib/voter-key";
import { getHomeFeed } from "@/services/home-feed";
import { getCriticVerdicts } from "@/services/critic-reviews";
import { getBirthdayBuckets, type BirthdayBuckets } from "@/services/telugu-birthdays";
import { getTeluguOttCalendar, type OttCalendarEntry } from "@/services/telugu-ott";
import { getIndianTodayIsoDate } from "@/lib/date";
import { getTitleSimilarityScore, normalizeMovieTitle } from "@/lib/title-matching";
import type { FeedItem } from "@/types/feed";
import type { CriticVerdictSummary, OttWidgetEntry } from "@/types/widgets";
import type { HeroSlide } from "@/types/hero";
import type { Movie } from "@/types/tmdb";
import { SITE_DESCRIPTION, SITE_NAME, pageMetadata } from "@/lib/seo";

export const metadata = {
  ...pageMetadata({ title: SITE_NAME, description: SITE_DESCRIPTION, path: "/" }),
  title: { absolute: `${SITE_NAME}: News, Trailers, Songs and Releases` },
};
export const dynamic = "force-dynamic";

const HERO_CANDIDATE_LIMIT = 12;

function dedupeMovies(collections: Movie[][]) {
  const seen = new Set<number>();
  const deduped: Movie[] = [];

  collections.forEach((movies) => {
    movies.forEach((movie) => {
      if (seen.has(movie.id)) return;

      seen.add(movie.id);
      deduped.push(movie);
    });
  });

  return deduped;
}

function selectHeroCandidates(collections: {
  latestReleases: Movie[];
  popular: Movie[];
  topRated: Movie[];
  upcoming: Movie[];
}) {
  return dedupeMovies([
    collections.latestReleases,
    collections.popular,
    collections.topRated,
    collections.upcoming,
  ])
    .slice(0, HERO_CANDIDATE_LIMIT);
}

const TOP_RATED_MIN_VOTE_AVG = 7.0;
const TOP_RATED_MIN_VOTE_COUNT = 50;

const EMPTY_BIRTHDAYS: BirthdayBuckets = { yesterday: [], today: [], tomorrow: [] };

interface HomeData {
  heroSlides: HeroSlide[];
  latestReleases: Movie[];
  upcoming: Movie[];
  feed: FeedItem[];
  verdicts: CriticVerdictSummary[];
  birthdays: BirthdayBuckets;
  ott: OttWidgetEntry[];
  polls: PollView[];
  quiz: QuizView[];
  boxOffice: BoxOfficeTable | null;
  todayIso: string;
}

// Polls and quiz questions also appear as feed cards, so the stream carries the
// same interactive items vcinema-style readers expect.
function communityFeedItems(polls: PollView[], quiz: QuizView[]): FeedItem[] {
  return [
    ...polls.map<FeedItem>((poll) => ({
      id: `poll-${poll.id}`,
      kind: "poll",
      title: poll.question,
      subtitle: poll.movieTitle ? `Poll · ${poll.movieTitle}` : `Poll · ${poll.totalVotes} votes`,
      image: null,
      date: poll.createdAt,
      href: `#poll-${poll.id}`,
      external: false,
    })),
    ...quiz.map<FeedItem>((question) => ({
      id: `quiz-${question.id}`,
      kind: "quiz",
      title: question.question,
      subtitle: `Quiz · ${question.category}`,
      image: null,
      date: question.createdAt,
      href: `#quiz-${question.id}`,
      external: false,
    })),
  ];
}

// Finds the catalogue movie a scraped title refers to (exact normalized match,
// else a strong similarity match) so widgets can link to our movie page.
function matchMovieByTitle(title: string, pool: Movie[]): Movie | null {
  const key = normalizeMovieTitle(title);
  if (!key) return null;
  let best: { movie: Movie; score: number } | null = null;
  for (const movie of pool) {
    const candidates = [movie.title, ...(movie.aliases ?? [])];
    for (const candidate of candidates) {
      const normalized = normalizeMovieTitle(candidate);
      if (normalized === key) return movie;
      const score = getTitleSimilarityScore(key, normalized);
      if (!best || score > best.score) best = { movie, score };
    }
  }
  return best && best.score >= 0.85 ? best.movie : null;
}

function toOttWidgetEntries(calendar: OttCalendarEntry[], pool: Movie[]): OttWidgetEntry[] {
  return calendar
    .filter((entry) => entry.language !== "other")
    .map((entry) => {
      const movie = matchMovieByTitle(entry.title, pool);
      return {
        title: entry.title,
        platform: entry.platform,
        logoPath: entry.logoPath,
        date: entry.date,
        url: entry.url,
        watchUrl: entry.watchUrl,
        language: entry.language,
        movieId: movie?.id ?? null,
        posterPath: movie?.poster_url ?? movie?.poster_path ?? null,
      };
    });
}

async function getData(): Promise<HomeData> {
  const todayIso = getIndianTodayIsoDate();
  const user = await getCurrentUser().catch(() => null);
  const voterKey = peekVoterKey(user);
  try {
    // Latest releases and upcoming already fold in admin-added movies at the
    // service layer; only the top-rated section needs a homepage-local merge
    // because it applies its own vote-average / vote-count thresholds.
    const [latestReleasesResult, popularResult, upcomingResult, topRatedResult, manualMovies] =
      await Promise.all([
        getLatestTeluguReleases(12).catch(() => [] as Movie[]),
        getPopularTeluguMovies(10).catch(() => [] as Movie[]),
        getUpcomingTeluguMovies(12).catch(() => [] as Movie[]),
        getTopRatedTeluguMovies(10).catch(() => [] as Movie[]),
        getManuallyAddedMovies().catch(() => [] as Movie[]),
      ]);

    let latestReleases = latestReleasesResult;
    let popular = popularResult;
    let upcoming = upcomingResult;
    let topRated = topRatedResult;

    if (manualMovies.length) {
      const topRatedAdditions = manualMovies.filter(
        (m) =>
          m.vote_average >= TOP_RATED_MIN_VOTE_AVG &&
          m.vote_count >= TOP_RATED_MIN_VOTE_COUNT
      );

      topRated = mergeUnique(topRated, topRatedAdditions);
      topRated.sort((a, b) => b.vote_average - a.vote_average);
      topRated = topRated.slice(0, 10);
    }

    // Attach IMDb ratings so every rating shown on the homepage (hero, widgets)
    // reflects IMDb rather than TMDB.
    [latestReleases, popular, upcoming, topRated] = await Promise.all([
      attachImdbRatings(latestReleases),
      attachImdbRatings(popular),
      attachImdbRatings(upcoming),
      attachImdbRatings(topRated),
    ]);

    const heroCandidates = selectHeroCandidates({
      latestReleases,
      popular,
      topRated,
      upcoming,
    });

    const [heroSlides, feed, rawVerdicts, birthdays, ottCalendar, polls, quiz, boxOffice] =
      await Promise.all([
        getHeroSlides(heroCandidates),
        getHomeFeed(),
        getCriticVerdicts(8),
        getBirthdayBuckets(todayIso).catch(() => EMPTY_BIRTHDAYS),
        getTeluguOttCalendar().catch(() => [] as OttCalendarEntry[]),
        getPollViews(voterKey, { activeOnly: true, limit: 5 }),
        getQuizViews(voterKey, { activeOnly: true, limit: 5, rotateDaily: true }),
        getBoxOfficeTables()
          .then((tables) => tables[0] ?? null)
          .catch(() => null),
      ]);

    const pool = dedupeMovies([latestReleases, upcoming, popular, topRated]);
    const verdicts: CriticVerdictSummary[] = rawVerdicts.map((verdict) => {
      const movie = matchMovieByTitle(verdict.movieTitle, pool);
      return {
        movieTitle: movie?.title ?? verdict.movieTitle,
        average: verdict.average,
        count: verdict.count,
        image: verdict.image,
        movieId: movie?.id ?? null,
        posterPath: movie?.poster_url ?? movie?.poster_path ?? null,
        latestUrl: verdict.reviews[0]?.url ?? null,
      };
    });

    return {
      heroSlides,
      latestReleases,
      upcoming,
      feed: [...communityFeedItems(polls, quiz), ...feed],
      verdicts,
      birthdays,
      ott: toOttWidgetEntries(ottCalendar, pool),
      polls,
      quiz,
      boxOffice,
      todayIso,
    };
  } catch (error) {
    console.error("Failed to load homepage data:", error);
    return {
      heroSlides: [],
      latestReleases: [],
      upcoming: [],
      feed: [],
      verdicts: [],
      birthdays: EMPTY_BIRTHDAYS,
      ott: [],
      polls: [],
      quiz: [],
      boxOffice: null,
      todayIso,
    };
  }
}

export default async function HomePage() {
  const {
    heroSlides,
    latestReleases,
    upcoming,
    feed,
    verdicts,
    birthdays,
    ott,
    polls,
    quiz,
    boxOffice,
    todayIso,
  } = await getData();

  const releasesToday = [...latestReleases, ...upcoming].filter(
    (movie) => movie.release_date === todayIso
  );

  return (
    <div className="overflow-x-clip bg-[var(--color-bg)]">
      <HomeLandingHero slides={heroSlides} scrollTargetId="home-feed" />

      <section id="home-content" className="scroll-mt-6 py-8 md:py-10">
        <div className="app-page-shell">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
            <div id="home-feed" className="min-w-0 scroll-mt-4">
              <FeedStream items={feed} />
            </div>

            <aside className="space-y-4 xl:sticky xl:top-4">
              <ReleasesWidget today={releasesToday} upcoming={upcoming} latest={latestReleases} />
              <CriticVerdictWidget verdicts={verdicts} />
              <BirthdaysWidget buckets={birthdays} todayIso={todayIso} />
              <BoxOfficeWidget table={boxOffice} />
              <OttWidget entries={ott} todayIso={todayIso} />
              <QuizWidget questions={quiz} />
              <PollWidget polls={polls} />
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
