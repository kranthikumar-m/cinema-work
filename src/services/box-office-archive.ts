import "server-only";
import sacnicSnapshot from "@/data/sacnic-snapshot.json";
import t2bSnapshot from "@/data/t2blive-snapshot.json";
import {
  hasDatabaseConfiguration,
  listBoxOfficeArchiveRows,
  upsertBoxOfficeArchiveRows,
  type BoxOfficeArchiveRow,
} from "@/lib/database";
import type { SacnicDetails, SacnicFilm } from "@/services/sacnic";
import type { T2bReport } from "@/services/t2blive";
import type { TollyboFigures, TollyboRating } from "@/services/tollybo";

/**
 * The last known box office figures per film and tracker, kept in the database
 * for good: a film's total stays available even if its source disappears. The
 * daily sync writes them and pages only read them. The copies that ship with
 * the app fill in until the first sync, and when there is no database.
 */

/** A T2BLive report with what's needed to list the film. */
export interface FilmReport extends T2bReport {
  title: string;
  posterPath: string | null;
  releaseDate: string;
}

/** A Sacnic film matched to its TMDB entry. */
export interface MatchedSacnicFilm extends SacnicFilm {
  movieId: number;
  posterPath: string | null;
}

export interface SacnicRecord {
  film: MatchedSacnicFilm;
  details: SacnicDetails | null;
}

export interface BoxOfficeArchive {
  t2blive: Map<number, FilmReport>;
  sacnic: Map<number, SacnicRecord>;
  tollybo: Map<number, TollyboFigures>;
  tollyboRating: Map<number, TollyboRating>;
}

export const T2B_SNAPSHOT_DATE = t2bSnapshot.savedOn;

const MEMORY_MS = 5 * 60_000;
let memory: { archive: BoxOfficeArchive; loadedAt: number } | null = null;
let loading: Promise<BoxOfficeArchive> | null = null;

function shippedArchive(): BoxOfficeArchive {
  const reports = t2bSnapshot.reports as unknown as FilmReport[];
  const films = sacnicSnapshot as unknown as MatchedSacnicFilm[];
  return {
    t2blive: new Map(reports.map((report) => [report.movieId, report])),
    sacnic: new Map(films.map((film) => [film.movieId, { film, details: null }])),
    tollybo: new Map(),
    tollyboRating: new Map(),
  };
}

async function loadFromDatabase(): Promise<BoxOfficeArchive> {
  const archive = shippedArchive();
  for (const row of await listBoxOfficeArchiveRows()) {
    if (!(row.source in archive)) continue;
    const records = archive[row.source as keyof BoxOfficeArchive] as Map<number, unknown>;
    records.set(row.movie_id, JSON.parse(row.payload));
  }
  return archive;
}

export async function getBoxOfficeArchive(): Promise<BoxOfficeArchive> {
  if (!hasDatabaseConfiguration()) return shippedArchive();
  if (memory && Date.now() - memory.loadedAt < MEMORY_MS) return memory.archive;

  loading ??= loadFromDatabase()
    .catch((error) => {
      console.warn("[box-office] saved figures unavailable; using the shipped copy.", error);
      return memory?.archive ?? shippedArchive();
    })
    .then((archive) => {
      memory = { archive, loadedAt: Date.now() };
      return archive;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

function toRow(
  source: keyof BoxOfficeArchive,
  movieId: number,
  record: unknown,
  figures: { days: number | null; gross: number | null; reportedOn: string | null }
): BoxOfficeArchiveRow {
  return {
    movie_id: movieId,
    source,
    days: figures.days,
    worldwide_gross: figures.gross,
    reported_on: figures.reportedOn,
    payload: JSON.stringify(record),
    updated_at: new Date().toISOString(),
  };
}

function buildRows(changes: Partial<BoxOfficeArchive>): BoxOfficeArchiveRow[] {
  const rows: BoxOfficeArchiveRow[] = [];
  changes.t2blive?.forEach((report, id) =>
    rows.push(
      toRow("t2blive", id, report, {
        days: report.days,
        gross: report.worldwideGross,
        reportedOn: report.reportedOn,
      })
    )
  );
  changes.sacnic?.forEach((record, id) =>
    rows.push(
      toRow("sacnic", id, record, {
        days: record.details?.lastDay ?? null,
        gross: record.film.worldwideGross,
        reportedOn: null,
      })
    )
  );
  changes.tollybo?.forEach((figures, id) =>
    rows.push(
      toRow("tollybo", id, figures, {
        days: figures.days,
        gross: figures.worldwideGross,
        reportedOn: figures.postedOn,
      })
    )
  );
  changes.tollyboRating?.forEach((rating, id) =>
    rows.push(
      toRow("tollyboRating", id, rating, { days: null, gross: null, reportedOn: rating.postedOn })
    )
  );
  return rows;
}

const ROWS_PER_WRITE = 50;

/** Saves new or updated records and makes them visible straight away. */
export async function saveToArchive(changes: Partial<BoxOfficeArchive>): Promise<number> {
  const rows = buildRows(changes);
  for (let i = 0; i < rows.length; i += ROWS_PER_WRITE) {
    await upsertBoxOfficeArchiveRows(rows.slice(i, i + ROWS_PER_WRITE));
  }
  if (rows.length) memory = null;
  return rows.length;
}
