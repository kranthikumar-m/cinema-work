import "server-only";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { getIndianTodayIsoDate } from "@/lib/date";
import { canonicalizeTeluguRomanization, normalizeMovieTitle } from "@/lib/title-matching";

/**
 * Box office reports and review ratings from T2BLive, read through the site's
 * public WordPress API. Its robots.txt allows search-style use (short excerpts
 * with a link), so we keep figures only and always credit and link the report.
 *
 * Reports come in English ("… Total WW Collections") and in Telugu, which often
 * continue after the English ones stop. Both contain the same English block of
 * figures; the Telugu ones lack the business and day-wise lists. The headline
 * number is the distributor SHARE; the gross sits in brackets after it.
 */

const API_URL = "https://t2blive.com/wp-json/wp/v2/posts";
const HEADERS = { "user-agent": "TeluguCinemaUpdatesBot/1.0", accept: "application/json" };
const REPORTS_CATEGORY = "6";
const REVIEWS_CATEGORY = "119";
const TELUGU_REPORTS_CATEGORY = "4";
const FINAL_REPORTS_CATEGORY = 17;
const LIST_PAGE_SIZE = 100;
const CONTENT_BATCH_SIZE = 20;
const REQUEST_PAUSE_MS = 500;
const RECENT_DAYS = 45;
const REVIEW_POSTS = 20;
// Final reports follow within about five months of release.
const MAX_DAYS_AFTER_RELEASE = 170;
const MIN_JOINED_TITLE_LENGTH = 7;
const MIN_SHORTENED_NAME_LENGTH = 14;
const AREA_TOTAL_TOLERANCE = 0.02;
const BUSINESS_TOTAL_TOLERANCE = 0.03;

/** Collections by distribution area, in crore. */
export interface AreaSplit {
  nizam: number;
  ceeded: number;
  andhra: number;
  restOfIndia: number;
  overseas: number;
  /** Rest of India and overseas together, when the report doesn't separate them. */
  elsewhere: number;
  /** Whether the areas add up to the worldwide share or the gross. */
  basis: "share" | "gross";
  /** Andhra's districts, when listed one by one. */
  districts?: { name: string; amount: number }[];
}

export interface T2bReport {
  movieId: number;
  url: string;
  /** ISO date of the report. */
  reportedOn: string;
  /** Days covered, or null for the final report. */
  days: number | null;
  /** All money figures are in crore rupees. */
  worldwideGross: number;
  worldwideShare: number;
  teluguStatesGross: number | null;
  /** What distributors paid for the film. */
  business: number | null;
  breakEven: number | null;
  /** Share as a percentage of the break-even target. */
  recovery: number | null;
  verdict: string | null;
  /** Worldwide gross per day, from day 1. */
  dailyGross: number[];
  areas?: AreaSplit | null;
  /** What distributors paid per area. */
  businessAreas?: AreaSplit | null;
}

export interface T2bReview {
  movieId: number;
  movieTitle: string;
  rating: number;
  url: string;
  publishedAt: string;
}

export interface FilmRef {
  id: number;
  title: string;
  release_date: string;
}

interface WordPressPost {
  id: number;
  date: string;
  link: string;
  title: { rendered: string };
  content?: { rendered: string };
  categories?: number[];
}

function toText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

async function fetchPosts(params: Record<string, string>): Promise<WordPressPost[]> {
  const url = new URL(API_URL);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  const response = await fetch(url, { headers: HEADERS });
  // WordPress answers 400 once the page number runs past the end.
  if (response.status === 400 && Number(params.page) > 1) return [];
  if (!response.ok) throw new Error(`T2BLive request failed: ${response.status}`);
  return (await response.json()) as WordPressPost[];
}

const pause = () => new Promise((resolve) => setTimeout(resolve, REQUEST_PAUSE_MS));

// --- Matching posts to films ------------------------------------------------

function toWords(text: string): string {
  // "Akhanda2" and "Hit3" are written without the space.
  const spaced = text.replace(/([a-z])(\d)/gi, "$1 $2");
  return normalizeMovieTitle(spaced)
    .split(" ")
    .map(canonicalizeTeluguRomanization)
    .filter(Boolean)
    .join(" ");
}

function titleVariants(title: string): string[] {
  const main = title.split(/[:–-]\s/)[0];
  return Array.from(new Set([title, main].map(toWords))).filter((words) => words.length >= 2);
}

/** Finds the film a headline is about; headlines often add the star's name. */
export function findFilm<T extends FilmRef>(
  text: string,
  postDate: string,
  films: T[]
): T | null {
  const haystack = ` ${toWords(text)} `;
  // Joined before canonicalizing, so "Raja Saab" and "Rajasaab" come out alike.
  const joined = canonicalizeTeluguRomanization(normalizeMovieTitle(text).replace(/ /g, ""));
  const isLongName = haystack.length >= MIN_SHORTENED_NAME_LENGTH;
  let best: { film: T; length: number } | null = null;

  for (const film of films) {
    const days = (Date.parse(postDate) - Date.parse(film.release_date)) / 86_400_000;
    if (!(days >= -3 && days <= MAX_DAYS_AFTER_RELEASE)) continue;
    for (const words of titleVariants(film.title)) {
      // Long titles also match without spaces ("ShankaraVaraPrasad").
      const compact = canonicalizeTeluguRomanization(
        normalizeMovieTitle(film.title.split(/[:–-]\s/)[0]).replace(/ /g, "")
      );
      const matches =
        haystack.includes(` ${words} `) ||
        (compact.length >= MIN_JOINED_TITLE_LENGTH && joined.includes(compact)) ||
        // Long titles get shortened: "Aadarsha Kutumbam [House No 47]".
        (isLongName && ` ${words} `.startsWith(haystack));
      if (matches && (!best || words.length > best.length)) {
        best = { film, length: words.length };
      }
    }
  }
  return best?.film ?? null;
}

// --- Reading a report -------------------------------------------------------

const AMOUNT = String.raw`([\d,]+(?:\.\d+)?)\s*~?\s*(C?R+|L)\b`;

function toCrore(value: string, unit: string): number {
  const amount = Number(value.replace(/,/g, ""));
  return /^l$/i.test(unit) ? amount / 100 : amount;
}

/** Reads "95.30CR(176.00CR~ Gross)" or "42.00CR(Share - 22.20CR~)". */
function readGrossAndShare(line: string): { gross: number; share: number } | null {
  const match = line.match(new RegExp(String.raw`${AMOUNT}[^(]{0,6}\(([^)]*)\)`, "i"));
  const inner = match?.[3].match(new RegExp(AMOUNT, "i"));
  if (!match || !inner) return null;

  const outside = toCrore(match[1], match[2]);
  const inside = toCrore(inner[1], inner[2]);
  const isGrossInside = /gross/i.test(match[3]);
  if (!isGrossInside && !/share/i.test(match[3])) return null;

  const gross = isGrossInside ? inside : outside;
  const share = isGrossInside ? outside : inside;
  // Distributors keep roughly half; anything else means we misread the line.
  const ratio = gross / share;
  return ratio >= 1.2 && ratio <= 3 ? { gross, share } : null;
}

// Reports for multilingual films give Telugu-only figures first and the overall
// ones last, so the last readable line wins.
function readAmountAfter(text: string, label: RegExp): number | null {
  const amounts = text
    .split("\n")
    .filter((line) => label.test(line))
    .map((line) => line.replace(label, "").match(new RegExp(AMOUNT, "i")))
    .filter((match): match is RegExpMatchArray => match !== null);
  const match = amounts.pop();
  return match ? toCrore(match[1], match[2]) : null;
}

const VERDICTS: [RegExp, string][] = [
  [/industry\s*hit/i, "Industry Hit"],
  [/triple\s*block\s*buster/i, "Triple Blockbuster"],
  [/double\s*block\s*buster/i, "Double Blockbuster"],
  [/block\s*buster/i, "Blockbuster"],
  [/super\s*hit/i, "Super Hit"],
  [/semi\s*hit/i, "Semi Hit"],
  [/double\s*disaster/i, "Double Disaster"],
  [/disaster/i, "Disaster"],
  [/above\s*average/i, "Above Average"],
  [/average/i, "Average"],
  [/flop/i, "Flop"],
  [/\bhit\b/i, "Hit"],
];

function readVerdict(text: string): string | null {
  // The verdict closes the profit/loss line, sometimes with a remark in brackets.
  const line = text.split("\n").find((item) => /(profit|loss)/i.test(item) && /\d/.test(item));
  const ending = line?.replace(/\([^)]*\)/g, "").split("-").pop() ?? "";
  return VERDICTS.find(([pattern]) => pattern.test(ending))?.[1] ?? null;
}

function readDailyGross(text: string, lastDay: number): number[] {
  const byDay = new Map<number, number>();
  const pattern = new RegExp(
    String.raw`Day\s*(\d+)\s*WW\s*Collections?[^\n(]*\(\s*${AMOUNT}[^)\n]*Gross`,
    "gi"
  );
  for (const match of text.matchAll(pattern)) {
    byDay.set(Number(match[1]), toCrore(match[2], match[3]));
  }
  const days: number[] = [];
  for (let day = 1; day <= lastDay && byDay.has(day); day += 1) days.push(byDay.get(day) as number);
  return days;
}

export type Area = Exclude<keyof AreaSplit, "basis" | "districts">;

const DISTRICT_NAMES: Record<string, string> = {
  ua: "Uttarandhra",
  east: "East Godavari",
  west: "West Godavari",
  guntur: "Guntur",
  krishna: "Krishna",
  nellore: "Nellore",
};

function toArea(label: string): Area | null {
  if (/^nizam$/i.test(label)) return "nizam";
  if (/^ceeded$/i.test(label)) return "ceeded";
  if (/^(andhra|ua|east|west|guntur|krishna|nellore)$/i.test(label)) return "andhra";
  if (/^(total )?(os|overseas)$/i.test(label)) return "overseas";
  if (/\+\s*(os|overseas)\b/i.test(label)) return "elsewhere";
  if (/^(ka|karnataka|ta|tamil|tamilnadu|ke|kerala|hindi|roi|dub)\b/i.test(label)) {
    return "restOfIndia";
  }
  return null;
}

interface AreaList {
  amounts: Record<Area, number>;
  districts: { name: string; amount: number }[];
  quotesGross: boolean;
  total: number;
}

/** Every area list in a report; each starts with Nizam. */
function readAreaLists(text: string): AreaList[] {
  const lists: AreaList[] = [];
  const areaLine = new RegExp(String.raw`^[^A-Za-z]*([A-Za-z+ ]{2,20}?)\s*[:=-]+\s*${AMOUNT}`, "i");

  for (const line of text.split("\n")) {
    const match = line.match(areaLine);
    const area = match ? toArea(match[1].trim()) : null;
    if (!match || !area) continue;
    if (area === "nizam") {
      const empty = { nizam: 0, ceeded: 0, andhra: 0, restOfIndia: 0, overseas: 0, elsewhere: 0 };
      lists.push({ amounts: empty, districts: [], quotesGross: false, total: 0 });
    }
    const list = lists.at(-1);
    if (!list) continue;
    const amount = toCrore(match[2], match[3]);
    list.amounts[area] += amount;
    list.total += amount;
    const district = DISTRICT_NAMES[match[1].trim().toLowerCase()];
    if (district) list.districts.push({ name: district, amount });
    if (/gross/i.test(line)) list.quotesGross = true;
  }
  return lists;
}

function toAreaSplit({ amounts, districts }: AreaList, basis: AreaSplit["basis"]): AreaSplit {
  return { ...amounts, basis, ...(districts.length ? { districts } : {}) };
}

/**
 * The area-wise collections. A report can also list the Telugu version and the
 * pre-release business, so only a list that adds up to the film's own total
 * is accepted.
 */
function readAreas(
  lists: AreaList[],
  totals: { gross: number; share: number }
): AreaSplit | null {
  for (const [index, list] of lists.entries()) {
    // Later lists are usually what distributors paid, unless they quote grosses.
    if (index > 0 && !list.quotesGross) continue;
    for (const basis of ["share", "gross"] as const) {
      if (Math.abs(list.total / totals[basis] - 1) <= AREA_TOTAL_TOLERANCE) {
        return toAreaSplit(list, basis);
      }
    }
  }
  return null;
}

/** What distributors paid per area: a later list that adds up to the business. */
function readBusinessAreas(lists: AreaList[], business: number | null): AreaSplit | null {
  if (!business) return null;
  const list = lists
    .slice(1)
    .find(
      (item) =>
        !item.quotesGross && Math.abs(item.total / business - 1) <= BUSINESS_TOTAL_TOLERANCE
    );
  return list ? toAreaSplit(list, "share") : null;
}

/** Days covered: "12 DAYS", "1st Day", "2 Weeks(14 Days)"; null when final. */
function readDays(title: string): number | null {
  const days = title.match(/(\d+)\s*(?:st|nd|rd|th)?\s*days?\b/i);
  if (days) return Number(days[1]);
  const weeks = title.match(/(\d+)\s*(?:st|nd|rd|th)?\s*weeks?\b/i);
  return weeks ? Number(weeks[1]) * 7 : null;
}

export function parseReport(post: WordPressPost, movieId: number): T2bReport | null {
  const text = toText(post.content?.rendered ?? "");
  // A similar line about pre-release business can follow; it has no gross.
  const totals = text
    .split("\n")
    .filter((line) => /Total\s*(WW|World\s*Wide)\b/i.test(line))
    .map(readGrossAndShare)
    .filter((found) => found !== null)
    .pop();
  if (!totals) return null;

  const teluguLine = text.split("\n").find((line) => /AP-?TG\s*Total/i.test(line));
  const teluguMatch = teluguLine ? readGrossAndShare(teluguLine) : null;
  const breakEven = readAmountAfter(text, /.*Break\s*Even/i);
  const days = readDays(toText(post.title.rendered));
  const areaLists = readAreaLists(text);
  const business = readAmountAfter(text, /.*Overall\s*(WW\s*)?Business/i);

  return {
    movieId,
    url: post.link,
    reportedOn: post.date.slice(0, 10),
    days,
    worldwideGross: totals.gross,
    worldwideShare: totals.share,
    teluguStatesGross: teluguMatch?.gross ?? null,
    business,
    breakEven,
    recovery: toRecovery(totals.share, breakEven),
    verdict: readVerdict(text),
    dailyGross: readDailyGross(text, days ?? 60),
    areas: readAreas(areaLists, totals),
    businessAreas: readBusinessAreas(areaLists, business),
  };
}

// --- Telugu reports ---------------------------------------------------------

/** "Here is Alias Rukmini Movie 11 Days Total World Wide Collections Report". */
function readReportHeading(text: string): { name: string; days: number | null } | null {
  const line = text
    .split("\n")
    .find(
      (item) =>
        /[A-Za-z].*(Total|Collections?).*Report/i.test(item) && /(Day|Week|Total|Run)/i.test(item)
    );
  if (!line) return null;
  return {
    name: line
      .replace(/^.*?Here\s*is\s*/i, "")
      .replace(/\b(movie|\d+\s*(st|nd|rd|th)?\s*(days?|weeks?)|total|ww|world).*$/i, ""),
    days: readDays(line),
  };
}

/** "25 కోట్ల టార్గెట్"; films in several languages give the overall target too. */
function readTeluguTarget(text: string): number | null {
  const targets = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*కోట్ల[^\d\n]{0,40}?టార్గెట్/g), (match) =>
    Number(match[1])
  );
  return targets.length ? Math.max(...targets) : null;
}

const TELUGU_VERDICTS: [string, string][] = [
  ["డబుల్ డిసాస్టర్", "Double Disaster"],
  ["డిసాస్టర్", "Disaster"],
  ["ట్రిపుల్ బ్లాక్ బస్టర్", "Triple Blockbuster"],
  ["డబుల్ బ్లాక్ బస్టర్", "Double Blockbuster"],
  ["బ్లాక్ బస్టర్", "Blockbuster"],
  ["సూపర్ హిట్", "Super Hit"],
];

/**
 * The verdict in the closing paragraph. The words also occur in passing, so one
 * only counts when it fits the share of the target that was earned.
 */
function readTeluguVerdict(text: string, recovery: number | null): string | null {
  const closing = text.trim().split("\n").pop() ?? "";
  const verdict = TELUGU_VERDICTS.find(([word]) => closing.includes(word))?.[1];
  if (!verdict || recovery === null) return null;
  return /Disaster/.test(verdict) === recovery < 80 && (recovery < 80 || recovery >= 100)
    ? verdict
    : null;
}

export function parseTeluguReport(post: WordPressPost, films: FilmRef[]): T2bReport | null {
  const text = toText(post.content?.rendered ?? "");
  const heading = readReportHeading(text);
  const film = heading ? findFilm(heading.name, post.date.slice(0, 10), films) : null;
  const report = film ? parseReport(post, film.id) : null;
  if (!heading || !report) return null;

  const isFinal = post.categories?.includes(FINAL_REPORTS_CATEGORY) ?? false;
  if (!isFinal && heading.days === null) return null;
  const breakEven = report.breakEven ?? readTeluguTarget(text);
  const recovery = toRecovery(report.worldwideShare, breakEven);
  return {
    ...report,
    days: isFinal ? null : heading.days,
    breakEven,
    recovery,
    verdict: isFinal ? readTeluguVerdict(text, recovery) : null,
  };
}

function toRecovery(share: number, breakEven: number | null): number | null {
  return breakEven ? Math.round((share / breakEven) * 100) : null;
}

/** Whether `a` should be shown over `b`: final figures, then more days. */
function isBetterReport(a: T2bReport, b: T2bReport): boolean {
  if ((a.days === null) !== (b.days === null)) return a.days === null;
  if (a.days !== null && b.days !== null && a.days !== b.days) return a.days > b.days;
  // The same period twice: prefer the version with the day-wise list.
  if (a.dailyGross.length !== b.dailyGross.length) return a.dailyGross.length > b.dailyGross.length;
  return a.reportedOn > b.reportedOn;
}

/** Continues the day-wise list with the difference between running totals. */
function extendDailyGross(reports: T2bReport[]): number[] {
  const longest = reports.reduce<number[]>(
    (best, { dailyGross }) => (dailyGross.length > best.length ? dailyGross : best),
    []
  );
  const totals = new Map(
    reports.flatMap(({ days, worldwideGross }) => (days ? [[days, worldwideGross] as const] : []))
  );
  const days = [...longest];
  for (let day = days.length + 1; day > 1; day += 1) {
    const total = totals.get(day);
    const before = totals.get(day - 1);
    if (!total || !before || total <= before) break;
    days.push(Number((total - before).toFixed(2)));
  }
  return days;
}

/** The best report for a film, with its gaps filled from the others. */
export function combineReports<T extends T2bReport>(reports: T[]): T {
  const best = reports.reduce((a, b) => (isBetterReport(b, a) ? b : a));
  const newestFirst = [...reports].sort((a, b) => b.reportedOn.localeCompare(a.reportedOn));
  const breakEven =
    best.breakEven ?? newestFirst.find((report) => report.breakEven)?.breakEven ?? null;
  return {
    ...best,
    breakEven,
    business: best.business ?? newestFirst.find((report) => report.business)?.business ?? null,
    businessAreas:
      best.businessAreas ??
      newestFirst.find((report) => report.businessAreas)?.businessAreas ??
      null,
    recovery: toRecovery(best.worldwideShare, breakEven),
    verdict: best.verdict ?? newestFirst.find((report) => report.verdict)?.verdict ?? null,
    dailyGross: extendDailyGross(reports),
  };
}

async function collectTeluguReports(
  films: FilmRef[],
  after: string,
  before: string | null
): Promise<T2bReport[]> {
  const reports: T2bReport[] = [];
  for (let page = 1; ; page += 1) {
    const posts = await fetchPosts({
      search: "Collections Report",
      categories: TELUGU_REPORTS_CATEGORY,
      after: `${after}T00:00:00`,
      ...(before ? { before: `${before}T00:00:00` } : {}),
      per_page: String(LIST_PAGE_SIZE),
      page: String(page),
      _fields: "id,date,link,title,content,categories",
    });
    for (const post of posts) {
      const report = parseTeluguReport(post, films);
      if (report) reports.push(report);
    }
    if (posts.length < LIST_PAGE_SIZE) return reports;
    await pause();
  }
}

// --- Collecting reports -----------------------------------------------------

async function collectEnglishReports(
  films: FilmRef[],
  after: string,
  before: string | null
): Promise<T2bReport[]> {
  // Titles first, so full articles are only fetched for the reports we keep.
  const latest = new Map<number, WordPressPost[]>();
  for (let page = 1; ; page += 1) {
    const posts = await fetchPosts({
      search: "Total WW Collections",
      categories: REPORTS_CATEGORY,
      after: `${after}T00:00:00`,
      ...(before ? { before: `${before}T00:00:00` } : {}),
      per_page: String(LIST_PAGE_SIZE),
      page: String(page),
      _fields: "id,date,link,title",
    });
    for (const post of posts) {
      const title = toText(post.title.rendered);
      if (!/WW\s*Collections/i.test(title) || /\bversion\b/i.test(title)) continue;
      const headline = title.replace(/\b(\d+\s*(st|nd|rd|th)?\s*(days?|weeks?)|total|ww|movie)\b.*$/i, "");
      const film = findFilm(headline, post.date.slice(0, 10), films);
      // Newest first; a spare covers a report we can't read.
      if (film) latest.set(film.id, [...(latest.get(film.id) ?? []), post].slice(0, 3));
    }
    if (posts.length < LIST_PAGE_SIZE) break;
    await pause();
  }

  const wanted = Array.from(latest.values()).flat();
  const content = new Map<number, WordPressPost>();
  for (let i = 0; i < wanted.length; i += CONTENT_BATCH_SIZE) {
    const batch = wanted.slice(i, i + CONTENT_BATCH_SIZE);
    await pause();
    const posts = await fetchPosts({
      include: batch.map((post) => post.id).join(","),
      per_page: String(batch.length),
      _fields: "id,date,link,title,content",
    });
    posts.forEach((post) => content.set(post.id, post));
  }

  const reports: T2bReport[] = [];
  for (const [movieId, posts] of latest) {
    for (const { id } of posts) {
      const post = content.get(id);
      const report = post ? parseReport(post, movieId) : null;
      if (report) {
        reports.push(report);
        break;
      }
    }
  }
  return reports;
}

export async function collectReports(
  films: FilmRef[],
  after: string,
  before: string | null = null
): Promise<T2bReport[]> {
  // One after the other, to go easy on the site.
  const english = await collectEnglishReports(films, after, before);
  await pause();
  const telugu = await collectTeluguReports(films, after, before);

  const byFilm = new Map<number, T2bReport[]>();
  for (const report of [...english, ...telugu]) {
    byFilm.set(report.movieId, [...(byFilm.get(report.movieId) ?? []), report]);
  }
  return Array.from(byFilm.values(), combineReports);
}

function daysBefore(iso: string, days: number): string {
  return new Date(Date.parse(iso) - days * 86_400_000).toISOString().slice(0, 10);
}

/** Films that could have a report in the period, in a stable order for caching. */
function filmsInPlay(films: FilmRef[], since: string, until: string): FilmRef[] {
  const earliest = daysBefore(since, MAX_DAYS_AFTER_RELEASE);
  return films
    .filter((film) => film.release_date >= earliest && film.release_date <= until)
    .map(({ id, title, release_date }) => ({ id, title, release_date }))
    .sort((a, b) => a.id - b.id);
}

// Reports for films still running change daily; older ones are settled.
const getRecentReports = cacheNonEmpty(
  (films: FilmRef[], today: string) => collectReports(films, daysBefore(today, RECENT_DAYS)),
  ["t2b-recent-v4"],
  { revalidate: 3 * 3600 }
);

const getSettledReports = cacheNonEmpty(
  async (films: FilmRef[], since: string, until: string) => ({
    loaded: true,
    reports: await collectReports(films, since, until),
  }),
  ["t2b-settled-v4"],
  { revalidate: 7 * 86400 },
  (result) => !result.loaded
);

/**
 * The latest report per film since `savedOn`, the date of the copy that ships
 * with the app. Returns what could be read; failures leave the saved figures.
 */
export async function getT2bReports(films: FilmRef[], savedOn: string): Promise<T2bReport[]> {
  const today = getIndianTodayIsoDate();
  const since = daysBefore(savedOn, 7);
  const recentStart = daysBefore(today, RECENT_DAYS);
  // Week-aligned, so the settled list isn't rebuilt every day.
  const settledEnd = daysBefore(recentStart, new Date(`${recentStart}T00:00:00Z`).getUTCDay());

  const [settled, recent] = await Promise.all([
    since < settledEnd
      ? getSettledReports(filmsInPlay(films, since, settledEnd), since, settledEnd)
          .then((result) => result.reports)
          .catch(() => [] as T2bReport[])
      : Promise.resolve([] as T2bReport[]),
    getRecentReports(filmsInPlay(films, recentStart, today), today).catch(() => [] as T2bReport[]),
  ]);
  return [...settled, ...recent];
}

// --- Review ratings ---------------------------------------------------------

/** Reviews are in Telugu and end with "… రేటింగ్ 2.75 స్టార్స్". */
function readReviewRating(text: string): number | null {
  const match = Array.from(text.matchAll(/రేటింగ్\s*([0-5](?:\.\d+)?)\s*స్టార్/g)).pop();
  return match ? Number(match[1]) : null;
}

const getCachedReviews = cacheNonEmpty(
  async (films: FilmRef[]): Promise<T2bReview[]> => {
    const posts = await fetchPosts({
      categories: REVIEWS_CATEGORY,
      per_page: String(REVIEW_POSTS),
      _fields: "id,date,link,title,content",
    });
    const reviews: T2bReview[] = [];
    for (const post of posts) {
      const text = toText(post.content?.rendered ?? "");
      const rating = readReviewRating(text);
      if (rating === null) continue;
      // The English name appears in the address and as "భోగి(Bhogi Movie)".
      const slug = decodeURIComponent(new URL(post.link).pathname).replace(/[-/]+/g, " ");
      const named = Array.from(text.matchAll(/\(([A-Za-z0-9 .:'&-]+?)\s*Movie\)/gi), (m) => m[1]);
      const film = findFilm([slug, ...named.slice(0, 3)].join(" "), post.date.slice(0, 10), films);
      if (film) {
        reviews.push({
          movieId: film.id,
          movieTitle: film.title,
          rating,
          url: post.link,
          publishedAt: `${post.date}+05:30`,
        });
      }
    }
    return reviews;
  },
  ["t2b-reviews-v1"],
  { revalidate: 6 * 3600 }
);

/** Star ratings from T2BLive's latest reviews, for the films given. */
export function getT2bReviews(films: FilmRef[]): Promise<T2bReview[]> {
  const today = getIndianTodayIsoDate();
  return getCachedReviews(filmsInPlay(films, today, today));
}
