import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { DatePicker } from "@/components/birthdays/DatePicker";
import { WishButton } from "@/components/birthdays/WishButton";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { getCurrentUser } from "@/lib/auth";
import { getIndianTodayIsoDate } from "@/lib/date";
import { pageMetadata } from "@/lib/seo";
import { cn, getImageUrl } from "@/lib/utils";
import { peekVoterKey } from "@/lib/voter-key";
import { getWishStates, type WishState } from "@/services/birthday-wishes";
import {
  ageOn,
  countBirthdays,
  getBirthdaysOn,
  shiftIsoDate,
  type BirthdayPerson,
} from "@/services/telugu-birthdays";

export const dynamic = "force-dynamic";

interface BirthdaysPageProps {
  searchParams: { date?: string | string[] };
}

const DAYS_AHEAD = 6;

function parseDate(value: string | string[] | undefined, today: string): string {
  const date = Array.isArray(value) ? value[0] : value;
  if (!date || !/^2\d{3}-\d{2}-\d{2}$/.test(date)) return today;
  const parsed = new Date(`${date}T00:00:00Z`);
  // Rejects dates like February 30, which would otherwise roll over.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : today;
}

function formatDay(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}

function dayName(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === shiftIsoDate(today, 1)) return "Tomorrow";
  if (iso === shiftIsoDate(today, -1)) return "Yesterday";
  return formatDay(iso, { weekday: "short" });
}

export function generateMetadata({ searchParams }: BirthdaysPageProps) {
  const today = getIndianTodayIsoDate();
  const date = parseDate(searchParams.date, today);
  const isToday = date === today;
  return pageMetadata({
    title: isToday
      ? "Telugu Celebrity Birthdays Today"
      : `Telugu Celebrity Birthdays on ${formatDay(date, { day: "numeric", month: "long" })}`,
    description:
      "Birthdays of Telugu actors, directors, music directors and other film people, with their ages. Send them a wish.",
    path: isToday ? "/birthdays" : `/birthdays?date=${date}`,
  });
}

function Portrait({ person, sizes }: { person: BirthdayPerson; sizes: string }) {
  return person.profile_path ? (
    <Image
      src={getImageUrl(person.profile_path, "w500")}
      alt=""
      fill
      sizes={sizes}
      className="object-cover object-top"
    />
  ) : (
    <div className="flex h-full items-center justify-center text-[var(--color-muted)]">
      <UserRound className="h-10 w-10" strokeWidth={1.4} />
    </div>
  );
}

interface BirthdayCardProps {
  person: BirthdayPerson;
  date: string;
  today: string;
  wish: WishState | undefined;
}

function BirthdayCard({ person, date, today, wish }: BirthdayCardProps) {
  const age = ageOn(person, date);
  const canWish = date === today || date === shiftIsoDate(today, -1);
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      <Link href={`/person/${person.id}`} className="group block">
        <div className="relative aspect-[4/5] overflow-hidden bg-[var(--color-bg-deep)]">
          <Portrait person={person} sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw" />
        </div>
        <div className="px-3 pt-3">
          <h3 className="line-clamp-2 font-[family-name:var(--font-heading)] text-[15px] font-bold leading-5 text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)]">
            {person.name}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--color-muted-strong)]">{person.role}</p>
        </div>
      </Link>
      <div className="mt-auto px-3 pb-3 pt-1.5">
        {age ? (
          <p className="text-sm font-semibold text-[var(--color-accent-strong)]">
            {date < today ? "Turned" : "Turns"} {age}
          </p>
        ) : null}
        {canWish ? (
          <div className="mt-2.5">
            <WishButton
              personId={person.id}
              name={person.name}
              initialCount={wish?.count ?? 0}
              initialHasWished={wish?.hasWished ?? false}
              isBelated={date !== today}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

function RememberedPerson({ person }: { person: BirthdayPerson }) {
  return (
    <li>
      <Link
        href={`/person/${person.id}`}
        className="group flex items-center gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 transition-colors hover:border-[rgba(194,154,98,0.4)]"
      >
        <div className="relative h-16 w-[52px] shrink-0 overflow-hidden rounded-lg bg-[var(--color-bg-deep)] grayscale">
          <Portrait person={person} sizes="52px" />
        </div>
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-[var(--color-text)] transition-colors group-hover:text-[var(--color-accent)]">
            {person.name}
          </h3>
          <p className="text-xs text-[var(--color-muted-strong)]">
            {person.role}
            {person.birthYear ? `, ${person.birthYear}–${person.deathYear}` : ""}
          </p>
        </div>
      </Link>
    </li>
  );
}

export default async function BirthdaysPage({ searchParams }: BirthdaysPageProps) {
  const today = getIndianTodayIsoDate();
  const date = parseDate(searchParams.date, today);
  // The strip follows the chosen day when it's outside the coming week.
  const isThisWeek = date >= shiftIsoDate(today, -1) && date <= shiftIsoDate(today, DAYS_AHEAD);
  const stripStart = shiftIsoDate(isThisWeek ? today : date, -1);
  const strip = Array.from({ length: DAYS_AHEAD + 2 }, (_, index) => shiftIsoDate(stripStart, index));

  const [people, counts, user] = await Promise.all([
    getBirthdaysOn(date),
    countBirthdays(strip),
    getCurrentUser().catch(() => null),
  ]);
  const living = people.filter((person) => person.deathYear === null);
  const remembered = people.filter((person) => person.deathYear !== null);
  const wishes = await getWishStates(
    Number(date.slice(0, 4)),
    living.map((person) => person.id),
    peekVoterKey(user)
  );

  return (
    <div className="app-page-shell py-8">
      <div className="mx-auto max-w-[1100px]">
        <SectionHeader title="Birthdays" href="/people" linkText="Cast & Crew" />

        <nav
          aria-label="Days"
          className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
        >
          {strip.map((day, index) => (
            <Link
              key={day}
              href={day === today ? "/birthdays" : `/birthdays?date=${day}`}
              aria-current={day === date ? "page" : undefined}
              className={cn(
                "flex min-w-[84px] flex-1 flex-col items-center rounded-2xl border px-3 py-2.5 transition-colors",
                day === date
                  ? "border-[rgba(194,154,98,0.46)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : "border-[var(--color-border)] text-[var(--color-muted-strong)] hover:border-[rgba(194,154,98,0.4)] hover:text-[var(--color-text)]"
              )}
            >
              <span className="text-xs">{dayName(day, today)}</span>
              <span className="font-[family-name:var(--font-heading)] text-base font-bold">
                {formatDay(day, { day: "numeric", month: "short" })}
              </span>
              <span className="text-[11px] opacity-75">
                {counts[index]} {counts[index] === 1 ? "person" : "people"}
              </span>
            </Link>
          ))}
        </nav>

        <div className="mb-5 mt-7 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
            {formatDay(date, { weekday: "long", day: "numeric", month: "long" })}
          </h2>
          <DatePicker value={date} />
        </div>

        {living.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
            {living.map((person) => (
              <BirthdayCard
                key={person.id}
                person={person}
                date={date}
                today={today}
                wish={wishes.get(person.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-[var(--color-border)] px-5 py-10 text-center text-sm text-[var(--color-muted-strong)]">
            {remembered.length
              ? "No birthdays to wish on this day."
              : "We don't know of any Telugu film birthdays on this day."}
          </p>
        )}

        {remembered.length ? (
          <section className="mt-10">
            <h2 className="mb-4 font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--color-text)]">
              Remembering
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {remembered.map((person) => (
                <RememberedPerson key={person.id} person={person} />
              ))}
            </ul>
          </section>
        ) : null}

        <p className="mt-10 text-xs leading-6 text-[var(--color-muted)]">
          Birth dates from Wikidata, checked against TMDB and Wikipedia. No age is shown where
          they disagree about the year.
        </p>
      </div>
    </div>
  );
}
