import "server-only";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { getPersonDetails } from "@/services/tmdb";
import { getTeluguPeople } from "@/services/telugu-people";
import birthdayList from "@/data/telugu-birthdays.json";
import { getIndianTodayIsoDate } from "@/lib/date";

/**
 * Birthdays of Telugu film people. Most come from a list that ships with the
 * app: everyone Wikidata credits on a Telugu film, with dates cross-checked
 * against TMDB and Wikipedia. Newcomers missing from it are looked up on TMDB
 * from the current Cast & Crew roster, once a day.
 */

const MAX_PEOPLE = 140;
const BATCH = 6;

export interface BirthdayPerson {
  id: number;
  name: string;
  profile_path: string | null;
  /** "MM-DD". */
  day: string;
  /** Null when sources disagree about the year, so no age is shown. */
  birthYear: number | null;
  deathYear: number | null;
  role: string;
  /** Telugu credits and general fame combined; higher is better known. */
  prominence: number;
}

export interface BirthdayBuckets {
  yesterday: BirthdayPerson[];
  today: BirthdayPerson[];
  tomorrow: BirthdayPerson[];
}

const buildBirthdayRoster = cacheNonEmpty(
  async (): Promise<BirthdayPerson[]> => {
    const roster = await getTeluguPeople();
    const picks = [
      ...roster.actors.slice(0, 70),
      ...roster.actresses.slice(0, 40),
      ...roster.directors.slice(0, 20),
      ...roster.music.slice(0, 10),
    ];
    const seen = new Set<number>();
    const unique = picks.filter((person) => {
      if (seen.has(person.id)) return false;
      seen.add(person.id);
      return true;
    }).slice(0, MAX_PEOPLE);

    const out: BirthdayPerson[] = [];
    for (let i = 0; i < unique.length; i += BATCH) {
      const batch = unique.slice(i, i + BATCH);
      const details = await Promise.all(
        batch.map((person) => getPersonDetails(person.id).catch(() => null))
      );
      details.forEach((detail, index) => {
        if (!detail?.birthday) return;
        out.push({
          id: detail.id,
          name: detail.name,
          profile_path: detail.profile_path ?? batch[index].profile_path,
          day: detail.birthday.slice(5, 10),
          birthYear: Number(detail.birthday.slice(0, 4)),
          deathYear: detail.deathday ? Number(detail.deathday.slice(0, 4)) : null,
          role: batch[index].role,
          prominence: batch[index].filmCount,
        });
      });
    }
    return out;
  },
  ["telugu-birthdays-v3"],
  { revalidate: 86400 }
);

type ListedPerson = Omit<BirthdayPerson, "profile_path">;

const LISTED = birthdayList as ListedPerson[];
const ADULT_AGE = 18;

export function shiftIsoDate(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The "MM-DD" values to celebrate on a date; leap-day births move to Feb 28. */
function celebratedDays(iso: string): string[] {
  const day = iso.slice(5, 10);
  const isShortFebruary = day === "02-28" && shiftIsoDate(iso, 1).slice(5, 10) === "03-01";
  return isShortFebruary ? [day, "02-29"] : [day];
}

/** The age someone turns on a date, when the birth year is known. */
export function ageOn(person: Pick<BirthdayPerson, "birthYear">, iso: string): number | null {
  return person.birthYear ? Number(iso.slice(0, 4)) - person.birthYear : null;
}

async function getEveryone(): Promise<(ListedPerson & { profile_path?: string | null })[]> {
  const recent = await buildBirthdayRoster().catch(() => [] as BirthdayPerson[]);
  const listed = new Set(LISTED.map((person) => person.id));
  return [...LISTED, ...recent.filter((person) => !listed.has(person.id))];
}

interface Portrait {
  name: string;
  profile_path: string | null;
  gender: number;
  deathYear: number | null;
}

/**
 * What can change after the list was made: photo, name, and whether the person
 * has died since, so that nobody is asked to wish them.
 */
const getPortrait = cacheNonEmpty(
  async (id: number): Promise<Portrait[]> => {
    const details = await getPersonDetails(id).catch(() => null);
    if (!details) return [];
    const { name, profile_path, gender, deathday } = details;
    return [{ name, profile_path, gender, deathYear: deathday ? Number(deathday.slice(0, 4)) : null }];
  },
  ["birthday-portrait-v1"],
  { revalidate: 86400 }
);

/** Everyone born on this calendar day, best known first. */
export async function getBirthdaysOn(iso: string, limit?: number): Promise<BirthdayPerson[]> {
  const days = celebratedDays(iso);
  const people = (await getEveryone())
    .filter((person) => days.includes(person.day))
    // Child actors' birthdays stay private.
    .filter((person) => (ageOn(person, iso) ?? ADULT_AGE) >= ADULT_AGE)
    .sort((a, b) => b.prominence - a.prominence)
    .slice(0, limit);

  return Promise.all(
    people.map(async (person) => {
      const [portrait] = await getPortrait(person.id);
      return {
        ...person,
        name: portrait?.name ?? person.name,
        profile_path: portrait?.profile_path ?? person.profile_path ?? null,
        deathYear: person.deathYear ?? portrait?.deathYear ?? null,
        role: person.role === "Actor" && portrait?.gender === 1 ? "Actress" : person.role,
      };
    })
  );
}

/** Whether a living person's birthday is on this date. */
export async function findBirthdayOn(personId: number, iso: string): Promise<boolean> {
  const days = celebratedDays(iso);
  return (await getEveryone()).some(
    (person) => person.id === personId && person.deathYear === null && days.includes(person.day)
  );
}

/** How many people have a birthday on each of these dates. */
export async function countBirthdays(isoDates: string[]): Promise<number[]> {
  const everyone = await getEveryone();
  return isoDates.map((iso) => {
    const days = celebratedDays(iso);
    return everyone.filter(
      (person) =>
        days.includes(person.day) && (ageOn(person, iso) ?? ADULT_AGE) >= ADULT_AGE
    ).length;
  });
}

const WIDGET_PEOPLE = 6;

/** Yesterday, today and tomorrow (Indian calendar day), with photos first. */
export async function getBirthdayBuckets(
  todayIso = getIndianTodayIsoDate()
): Promise<BirthdayBuckets> {
  const load = async (offset: number) =>
    (await getBirthdaysOn(shiftIsoDate(todayIso, offset), WIDGET_PEOPLE * 2))
      .filter((person) => person.deathYear === null)
      .sort((a, b) => Number(Boolean(b.profile_path)) - Number(Boolean(a.profile_path)))
      .slice(0, WIDGET_PEOPLE);
  const [yesterday, today, tomorrow] = await Promise.all([load(-1), load(0), load(1)]);
  return { yesterday, today, tomorrow };
}

/** Warms the roster cache; called from the cron so visitors never wait on it. */
export async function warmBirthdayRoster(): Promise<number> {
  try {
    return (await buildBirthdayRoster()).length;
  } catch {
    return 0;
  }
}
