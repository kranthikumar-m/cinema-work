import "server-only";
import { listPollRecords, listQuizQuestionRecords } from "@/lib/database";
import birthdayList from "@/data/telugu-birthdays.json";
import { getIndianTodayIsoDate } from "@/lib/date";
import { getBoxOfficeTables, getRunningFilms, type BoxOfficeEntry } from "@/services/box-office";
import { getLatestTeluguReleases, getUpcomingTeluguMovies } from "@/services/telugu-movies";
import { getMovieCredits } from "@/services/tmdb";
import type { Credits, Movie } from "@/types/tmdb";

/**
 * Writes quiz questions and polls from data the site already has, for an admin
 * to approve. Nothing here is published by itself. Every quiz draft is built so
 * that exactly one option is right: wrong options are checked against the same
 * data the answer came from.
 */

export interface QuizDraft {
  question: string;
  options: string[];
  correctIndex: number;
  category: string;
  /** Where the answer comes from, for the admin to judge. */
  source: string;
}

export interface PollDraft {
  question: string;
  options: string[];
  movieId: number | null;
  movieTitle: string | null;
  /** ISO date after which the question no longer makes sense. */
  closesOn: string | null;
}

const OPTION_COUNT = 4;
const CREDITS_BATCH = 8;
const MAX_FILMS = 60;
const LEAD_ACTORS = 2;
// The winner must clearly lead, since box office figures are estimates.
const CLEAR_LEAD = 1.3;
const FAMOUS = 40;

// --- Random but repeatable choices --------------------------------------------

type Random = () => number;

/** Mulberry32: the same seed always gives the same suggestions. */
function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function sample<T>(items: T[], count: number, random: Random): T[] {
  return shuffle(items, random).slice(0, count);
}

/** Mixes the answer in with the wrong options, or null without enough of them. */
function buildQuiz(
  answer: string,
  wrong: string[],
  random: Random,
  rest: Pick<QuizDraft, "question" | "category" | "source">
): QuizDraft | null {
  const distinct = Array.from(new Set(wrong)).filter((option) => option !== answer);
  if (distinct.length < OPTION_COUNT - 1) return null;
  const options = shuffle([answer, ...sample(distinct, OPTION_COUNT - 1, random)], random);
  return { ...rest, options, correctIndex: options.indexOf(answer) };
}

// --- Film facts ----------------------------------------------------------------

interface FilmFacts {
  title: string;
  year: number;
  directors: string[];
  composers: string[];
  cast: string[];
}

function jobNames(credits: Credits, test: RegExp): string[] {
  return Array.from(
    new Set(credits.crew.filter((member) => test.test(member.job)).map((member) => member.name))
  );
}

async function loadFilmFacts(entries: BoxOfficeEntry[]): Promise<FilmFacts[]> {
  const facts: FilmFacts[] = [];
  for (let i = 0; i < entries.length; i += CREDITS_BATCH) {
    const batch = entries.slice(i, i + CREDITS_BATCH);
    const credits = await Promise.all(
      batch.map((entry) =>
        entry.movieId ? getMovieCredits(entry.movieId).catch(() => null) : null
      )
    );
    credits.forEach((credit, index) => {
      const { title, year } = batch[index];
      if (!credit || !year) return;
      facts.push({
        title,
        year,
        directors: jobNames(credit, /^Director$/),
        composers: jobNames(credit, /^(Original Music Composer|Music|Music Director)$/),
        cast: credit.cast.map((member) => member.name),
      });
    });
  }
  return facts;
}

function directorQuestions(films: FilmFacts[], random: Random): (QuizDraft | null)[] {
  const everyone = films.flatMap((film) => film.directors);
  return films
    .filter((film) => film.directors.length === 1)
    .map((film) =>
      buildQuiz(film.directors[0], everyone, random, {
        question: `Who directed "${film.title}" (${film.year})?`,
        category: "Directors",
        source: "TMDB credits",
      })
    );
}

function musicQuestions(films: FilmFacts[], random: Random): (QuizDraft | null)[] {
  const everyone = films.flatMap((film) => film.composers);
  return films
    .filter((film) => film.composers.length === 1)
    .map((film) =>
      buildQuiz(film.composers[0], everyone, random, {
        question: `Who composed the music for "${film.title}" (${film.year})?`,
        category: "Music",
        source: "TMDB credits",
      })
    );
}

function castQuestions(films: FilmFacts[], random: Random): (QuizDraft | null)[] {
  return films.flatMap((film) =>
    film.cast.slice(0, LEAD_ACTORS).map((actor) => {
      // Checked against full casts, so a cameo can't make a second right answer.
      const without = films.filter((other) => !other.cast.includes(actor));
      return buildQuiz(film.title, without.map((other) => other.title), random, {
        question: `Which of these films stars ${actor}?`,
        category: "Actors",
        source: "TMDB cast lists",
      });
    })
  );
}

function yearQuestions(films: FilmFacts[], random: Random): (QuizDraft | null)[] {
  const thisYear = Number(getIndianTodayIsoDate().slice(0, 4));
  return films.map((film) => {
    const nearby = [-3, -2, -1, 1, 2, 3]
      .map((offset) => film.year + offset)
      .filter((year) => year <= thisYear);
    return buildQuiz(String(film.year), nearby.map(String), random, {
      question: `In which year did "${film.title}" release?`,
      category: "Film history",
      source: "TMDB release date",
    });
  });
}

function earningsQuestions(entries: BoxOfficeEntry[], random: Random, count: number): QuizDraft[] {
  const drafts: QuizDraft[] = [];
  for (let attempt = 0; attempt < count * 4 && drafts.length < count; attempt += 1) {
    const films = sample(entries, OPTION_COUNT, random);
    const [first, second] = [...films].sort((a, b) => b.amount - a.amount);
    if (!second || first.amount < second.amount * CLEAR_LEAD) continue;
    const options = films.map((film) => film.title);
    drafts.push({
      question: "Which of these films earned the most worldwide?",
      options,
      correctIndex: options.indexOf(first.title),
      category: "Box office",
      source: `Trade estimates: ${first.title} ${first.gross}, ${second.title} ${second.gross}`,
    });
  }
  return drafts;
}

function birthdayQuestions(random: Random, count: number): (QuizDraft | null)[] {
  const famous = birthdayList.filter((person) => person.prominence >= FAMOUS && !person.deathYear);
  return sample(famous, count, random).map((person) => {
    const others = famous.filter((other) => other.day !== person.day);
    const date = new Date(`2024-${person.day}T00:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
    return buildQuiz(person.name, others.map((other) => other.name), random, {
      question: `Whose birthday is on ${date}?`,
      category: "Birthdays",
      source: "Birthdays page",
    });
  });
}

/** Takes turns between question types, so the list isn't all of one kind. */
function interleave<T>(groups: T[][]): T[] {
  const longest = Math.max(0, ...groups.map((group) => group.length));
  return Array.from({ length: longest }, (_, index) =>
    groups.flatMap((group) => (index < group.length ? [group[index]] : []))
  ).flat();
}

export async function getQuizDrafts(seed: number, count: number): Promise<QuizDraft[]> {
  const random = createRandom(seed);
  const [tables, existing] = await Promise.all([
    getBoxOfficeTables(),
    listQuizQuestionRecords().catch(() => []),
  ]);
  const listed = tables.find((table) => table.view === "all-time")?.entries ?? [];
  // Well-known films only: the all-time earners and this year's biggest.
  const films = new Map(
    [...listed, ...(tables[0]?.entries.slice(0, 10) ?? [])]
      .filter((entry) => entry.movieId)
      .map((entry) => [entry.movieId, entry])
  );
  const facts = shuffle(await loadFilmFacts(Array.from(films.values()).slice(0, MAX_FILMS)), random);

  // The same question can recur with other films, so its options count too.
  const keyOf = (question: string, options: string[]) =>
    question.startsWith("Which of these films earned")
      ? `${question}|${[...options].sort().join("|")}`
      : question;
  const asked = new Set(
    existing.map((row) => {
      try {
        return keyOf(row.question, JSON.parse(row.options) as string[]);
      } catch {
        return row.question;
      }
    })
  );

  const drafts = interleave([
    directorQuestions(facts, random),
    shuffle(castQuestions(facts, random), random),
    shuffle(musicQuestions(facts, random), random),
    earningsQuestions(listed, random, Math.ceil(count / 3)),
    birthdayQuestions(random, count),
    shuffle(yearQuestions(facts, random), random),
  ]);
  const result: QuizDraft[] = [];
  for (const draft of drafts) {
    if (!draft) continue;
    const key = keyOf(draft.question, draft.options);
    if (asked.has(key)) continue;
    asked.add(key);
    result.push(draft);
    if (result.length === count) break;
  }
  return result;
}

// --- Polls ----------------------------------------------------------------------

const DAY_MS = 86_400_000;
const MILESTONES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
// How long after release people are still asked about a film.
const OPINION_DAYS = 45;
const REACHABLE_IN_DAYS = 12;

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

function filmPolls(released: Movie[], today: string): PollDraft[] {
  const since = addDays(today, -OPINION_DAYS);
  return released
    .filter((movie) => movie.release_date >= since && movie.release_date < today)
    .slice(0, 6)
    .map((movie) => ({
      question: `What did you think of "${movie.title}"?`,
      options: ["Loved it", "Good, worth a watch", "Just average", "Didn't like it"],
      movieId: movie.id,
      movieTitle: movie.title,
      closesOn: addDays(movie.release_date, 90),
    }));
}

function upcomingPolls(upcoming: Movie[], today: string): PollDraft[] {
  const dated = upcoming
    .filter((movie) => movie.release_date > today)
    .sort((a, b) => a.release_date.localeCompare(b.release_date));
  const drafts: PollDraft[] = [];

  // At least a week away, since the poll closes when the first of them opens.
  const next = dated
    .filter(
      (movie) =>
        movie.release_date > addDays(today, 7) && movie.release_date <= addDays(today, 90)
    )
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 5);
  if (next.length >= 3) {
    drafts.push({
      question: "Which upcoming film are you most excited about?",
      options: next.map((movie) => movie.title),
      movieId: null,
      movieTitle: null,
      closesOn: next.map((movie) => movie.release_date).sort()[0],
    });
  }
  for (const movie of dated.slice(0, 5)) {
    drafts.push({
      question: `When will you watch "${movie.title}"?`,
      options: ["First day, first show", "In the first week", "When it comes to OTT", "Not interested"],
      movieId: movie.id,
      movieTitle: movie.title,
      closesOn: movie.release_date,
    });
  }
  return drafts;
}

export async function getPollDrafts(seed: number, count: number): Promise<PollDraft[]> {
  const random = createRandom(seed);
  const today = getIndianTodayIsoDate();
  const [tables, running, released, upcoming, existing] = await Promise.all([
    getBoxOfficeTables(),
    getRunningFilms(),
    getLatestTeluguReleases(20).catch(() => [] as Movie[]),
    getUpcomingTeluguMovies(20).catch(() => [] as Movie[]),
    listPollRecords(false).catch(() => []),
  ]);

  const milestonePolls = running.flatMap(({ report, latestDay }): PollDraft[] => {
    const target = MILESTONES.find((amount) => amount > report.worldwideGross * 1.05);
    // Only when it's within reach at the current pace, so the answer isn't obvious.
    const reachable = report.worldwideGross + (latestDay ?? 0) * REACHABLE_IN_DAYS;
    if (!target || target > reachable) return [];
    return [
      {
        question: `Will "${report.title}" cross ₹${target} Cr worldwide?`,
        options: ["Yes, easily", "Just about", "No"],
        movieId: report.movieId,
        movieTitle: report.title,
        closesOn: addDays(report.releaseDate, 45),
      },
    ];
  });

  const yearPolls = tables.slice(0, 2).flatMap((table): PollDraft[] =>
    /^\d{4}$/.test(table.view) && table.entries.length >= 5
      ? [
          {
            question: `Which was your favourite Telugu film of ${table.view}?`,
            options: table.entries.slice(0, 6).map((entry) => entry.title),
            movieId: null,
            movieTitle: null,
            closesOn: null,
          },
        ]
      : []
  );

  const asked = new Set(existing.map((poll) => poll.question));
  return interleave([
    yearPolls,
    shuffle(milestonePolls, random),
    shuffle(upcomingPolls(upcoming, today), random),
    shuffle(filmPolls(released, today), random),
  ])
    .filter((draft) => !asked.has(draft.question))
    .slice(0, count);
}
