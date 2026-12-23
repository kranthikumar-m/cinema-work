import "server-only";
import {
  getBoxOfficeSyncRecord,
  hasDatabaseConfiguration,
  setBoxOfficeSyncRecord,
} from "@/lib/database";
import { getIndianCurrentYear, getIndianTodayIsoDate } from "@/lib/date";
import {
  getBoxOfficeArchive,
  saveToArchive,
  T2B_SNAPSHOT_DATE,
  type BoxOfficeArchive,
  type FilmReport,
  type MatchedSacnicFilm,
  type SacnicRecord,
} from "@/services/box-office-archive";
import { getBoxOfficeFilms, matchSacnicFilms } from "@/services/box-office";
import {
  fetchSacnicDetails,
  fetchSacnicFilms,
  REQUEST_PAUSE_MS,
  type SacnicFilm,
} from "@/services/sacnic";
import { combineReports, fetchT2bReports } from "@/services/t2blive";
import { fetchTollyboData, isFilmTag } from "@/services/tollybo";

/**
 * The once-a-day check of every tracker. New figures are saved to the database
 * and nothing is ever deleted: a film's last total stays when its source stops
 * reporting or disappears.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
// 3:30 AM in India: the day's shows are over and that day's reports are out.
const SYNC_HOUR_UTC = 22;
const RETRY_AFTER_MS = HOUR_MS;
// Reports are re-read from a little before the last check, in case of late ones.
const OVERLAP_DAYS = 3;
// How long after release a film's daily occupancy is worth reading.
const RUN_DAYS = 45;
const FINISHED_AFTER_DAYS = 4;
const MAX_DETAIL_FILMS = 15;

type Film = Awaited<ReturnType<typeof getBoxOfficeFilms>>[number];

function daysSince(isoDate: string): number {
  return (Date.parse(getIndianTodayIsoDate()) - Date.parse(isoDate)) / DAY_MS;
}

function isoDaysBefore(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate) - days * DAY_MS).toISOString().slice(0, 10);
}

async function syncT2b(archive: BoxOfficeArchive, films: Film[], since: string) {
  const byId = new Map(films.map((film) => [film.id, film]));
  const changes = new Map<number, FilmReport>();
  for (const report of await fetchT2bReports(films, since)) {
    const film = byId.get(report.movieId);
    if (!film) continue;
    const known = archive.t2blive.get(report.movieId);
    const current: FilmReport = {
      ...report,
      title: film.title,
      posterPath: film.poster_path,
      releaseDate: film.release_date,
    };
    const best = known ? combineReports([known, current]) : current;
    if (JSON.stringify(best) !== JSON.stringify(known)) changes.set(report.movieId, best);
  }
  return saveToArchive({ t2blive: changes });
}

async function syncTollybo(films: Film[], archive: BoxOfficeArchive, lookbackDays: number) {
  const { figures, ratings } = await fetchTollyboData(lookbackDays);
  const changes = { tollybo: new Map(archive.tollybo), tollyboRating: new Map(archive.tollyboRating) };
  const findFilm = (tag: string, postedOn: string) =>
    films.find((film) =>
      isFilmTag(tag, postedOn, { title: film.title, releaseDate: film.release_date })
    );

  for (const item of figures) {
    const film = findFilm(item.tag, item.postedOn);
    const known = film && changes.tollybo.get(film.id);
    if (film && (!known || item.days >= known.days)) changes.tollybo.set(film.id, item);
  }
  for (const item of ratings) {
    const film = findFilm(item.tag, item.postedOn);
    const known = film && changes.tollyboRating.get(film.id);
    if (film && (!known || item.postedOn >= known.postedOn)) changes.tollyboRating.set(film.id, item);
  }
  return saveToArchive(changes);
}

/** Drops the city and state tables once a run is over; totals and days stay. */
function trimFinished(record: SacnicRecord): SacnicRecord {
  const { details, film } = record;
  if (!details || daysSince(film.releaseDate) - details.lastDay <= FINISHED_AFTER_DAYS) return record;
  return {
    film,
    details: {
      ...details,
      live: null,
      latest: details.latest && { ...details.latest, periods: [], breakdowns: {} },
    },
  };
}

async function readSacnicFilms(): Promise<SacnicFilm[]> {
  const year = getIndianCurrentYear();
  // Films from late December are still earning in the new year.
  const isEarlyInYear = getIndianTodayIsoDate().slice(5, 7) <= "02";
  const lists = await Promise.all(
    (isEarlyInYear ? [year, year - 1] : [year]).map((item) => fetchSacnicFilms(item))
  );
  return lists.flat();
}

async function syncSacnic(archive: BoxOfficeArchive, films: Film[]) {
  const matched = matchSacnicFilms(await readSacnicFilms(), films);
  const records = new Map(archive.sacnic);
  for (const film of matched) {
    const known = records.get(film.movieId);
    // Keep the last known total if the site has since blanked it.
    const merged: MatchedSacnicFilm = {
      ...film,
      indiaNet: film.indiaNet ?? known?.film.indiaNet ?? null,
      worldwideGross: film.worldwideGross ?? known?.film.worldwideGross ?? null,
    };
    records.set(film.movieId, trimFinished({ film: merged, details: known?.details ?? null }));
  }
  let saved = await saveToArchive({ sacnic: records });

  // Two pages per film, slowly, since the site refuses bursts.
  const running = matched
    .filter((film) => film.indiaNet && daysSince(film.releaseDate) <= RUN_DAYS)
    .sort((a, b) => (b.indiaNet ?? 0) - (a.indiaNet ?? 0))
    .slice(0, MAX_DETAIL_FILMS);
  for (const film of running) {
    await new Promise((resolve) => setTimeout(resolve, REQUEST_PAUSE_MS));
    const details = await fetchSacnicDetails(film.slug, film.indiaNet ?? 0);
    const known = records.get(film.movieId);
    if (!details || !known || details.lastDay < (known.details?.lastDay ?? 0)) continue;
    saved += await saveToArchive({
      sacnic: new Map([[film.movieId, trimFinished({ film: known.film, details })]]),
    });
  }
  return saved;
}

export interface SyncResult {
  saved: Record<string, number>;
  errors: string[];
}

/**
 * The date of the newest saved record. Each source continues from its own, so
 * one that was down for a while catches up on everything it missed.
 */
function newestDate(dates: Iterable<string>): string {
  return Array.from(dates).reduce((a, b) => (b > a ? b : a), T2B_SNAPSHOT_DATE);
}

async function runSync(isFirst: boolean): Promise<SyncResult> {
  const films = await getBoxOfficeFilms();
  const archive = await getBoxOfficeArchive();
  const result: SyncResult = { saved: {}, errors: [] };

  // The first run also stores everything the app ships with.
  if (isFirst) result.saved.shipped = await saveToArchive(archive);

  const lastReport = newestDate(Array.from(archive.t2blive.values(), (item) => item.reportedOn));
  const lastPost = newestDate(
    [...archive.tollybo.values(), ...archive.tollyboRating.values()].map((item) => item.postedOn)
  );
  const sources: [string, () => Promise<number>][] = [
    ["t2blive", () => syncT2b(archive, films, isoDaysBefore(lastReport, OVERLAP_DAYS))],
    ["tollybo", () => syncTollybo(films, archive, Math.ceil(daysSince(lastPost)) + 1)],
    ["sacnic", () => syncSacnic(archive, films)],
  ];
  // Separately, so one site being down doesn't hold back the others.
  for (const [name, sync] of sources) {
    try {
      result.saved[name] = await sync();
    } catch (error) {
      result.errors.push(`${name}: ${error instanceof Error ? error.message : "failed"}`);
    }
  }
  return result;
}

let running: Promise<SyncResult> | null = null;

/** Checks every tracker now. Calls made while one is running share its result. */
export function syncBoxOffice(): Promise<SyncResult> {
  running ??= (async () => {
    const previous = await getBoxOfficeSyncRecord();
    const started = new Date().toISOString();
    await setBoxOfficeSyncRecord({
      started_at: started,
      finished_at: previous?.finished_at ?? null,
    });
    const result = await runSync(!previous?.finished_at);
    // If neither main site answered, leave the check due so it's tried again.
    const reachedAny = "t2blive" in result.saved || "sacnic" in result.saved;
    await setBoxOfficeSyncRecord({
      started_at: started,
      finished_at: reachedAny ? new Date().toISOString() : (previous?.finished_at ?? null),
    });
    console.log("[box-office] daily check", JSON.stringify(result));
    return result;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** When today's check became due: the latest 3:30 AM in India. */
function lastDueTime(now: number): number {
  const due = new Date(now);
  due.setUTCHours(SYNC_HOUR_UTC, 0, 0, 0);
  return due.getTime() <= now ? due.getTime() : due.getTime() - DAY_MS;
}

/**
 * Runs the daily check if it hasn't happened yet. Used where no scheduler calls
 * the cron route, such as on a home computer; visitors don't wait for it.
 */
export async function syncBoxOfficeIfDue(): Promise<void> {
  if (running || !hasDatabaseConfiguration()) return;
  const now = Date.now();
  const sync = await getBoxOfficeSyncRecord();
  const finished = Date.parse(sync?.finished_at ?? "") || 0;
  const started = Date.parse(sync?.started_at ?? "") || 0;
  if (finished >= lastDueTime(now) || now - started < RETRY_AFTER_MS) return;
  await syncBoxOffice();
}
