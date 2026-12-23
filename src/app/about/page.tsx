import { ContactSection, TextLink, TextPage, TextSection } from "@/components/shared/TextPage";
import { SITE_NAME, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "About",
  description: `What ${SITE_NAME} covers, where its information comes from, and how the box office figures are put together.`,
  path: "/about",
});

const SECTIONS = [
  { href: "/movies", name: "Movies", text: "new, upcoming and streaming Telugu films, with cast, trailers and photos" },
  { href: "/box-office", name: "Box office", text: "daily collections, business and verdicts" },
  { href: "/news", name: "News", text: "headlines from Telugu film sites, linked to the full stories" },
  { href: "/reviews", name: "Reviews", text: "what critics said, and reviews from our readers" },
  { href: "/music", name: "Music", text: "soundtracks and song videos" },
  { href: "/people", name: "Cast and crew", text: "actors, directors and their films" },
  { href: "/birthdays", name: "Birthdays", text: "who in Telugu cinema is celebrating today" },
];

const SOURCES = [
  { href: "https://www.themoviedb.org", name: "TMDB", text: "films, cast, posters and photos" },
  { href: "https://www.wikipedia.org", name: "Wikipedia and Wikidata", text: "release lists and birthdays" },
  { href: "https://www.omdbapi.com", name: "OMDb", text: "IMDb ratings" },
  { href: "https://www.justwatch.com", name: "JustWatch", text: "where to watch, through TMDB" },
  { href: "https://www.youtube.com", name: "YouTube", text: "trailers and songs" },
  { href: "https://open.spotify.com", name: "Spotify", text: "albums and track lists" },
  { href: "https://genius.com", name: "Genius", text: "lyrics" },
  { href: "https://www.123telugu.com", name: "123telugu", text: "news, reviews and OTT dates" },
  { href: "https://www.gulte.com", name: "Gulte", text: "news and reviews" },
  { href: "https://teluguone.com", name: "TeluguOne", text: "news" },
  { href: "https://t2blive.com", name: "T2BLive", text: "box office, our main source" },
  { href: "https://sacnic.com", name: "Sacnic", text: "box office and theatre details" },
  { href: "https://x.com/TollyBO", name: "TollyBO", text: "box office" },
];

export default function AboutPage() {
  return (
    <TextPage
      title={`About ${SITE_NAME}`}
      intro="We follow Telugu cinema in one place: what's releasing, what's earning, what critics think, and where to watch it."
    >
      <TextSection title="What you'll find here">
        <ul>
          {SECTIONS.map((section) => (
            <li key={section.href}>
              <TextLink href={section.href}>{section.name}</TextLink>: {section.text}
            </li>
          ))}
        </ul>
      </TextSection>

      <TextSection id="box-office" title="How the box office figures work">
        <p>
          Telugu cinema has no single official source for collections. The figures here are trade
          estimates, and they often differ from what a film&apos;s producers announce.
        </p>
        <p>
          We use T2BLive first. Where it has no figure, we use Sacnic or TollyBO, and every report
          names its source. Reports are checked once a day, so a number can change as better ones
          come in.
        </p>
      </TextSection>

      <TextSection id="sources" title="Where our information comes from">
        <ul>
          {SOURCES.map((source) => (
            <li key={source.name}>
              <TextLink href={source.href}>{source.name}</TextLink>: {source.text}
            </li>
          ))}
        </ul>
        <p>
          This product uses the TMDB API but is not endorsed or certified by TMDB. The other
          companies listed here don&apos;t endorse or run this site either. News stories, posters,
          photos, videos and music belong to their owners.
        </p>
      </TextSection>

      <ContactSection>Spotted a mistake, or want something you own taken down?</ContactSection>
    </TextPage>
  );
}
