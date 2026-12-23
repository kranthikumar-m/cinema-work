import { ContactSection, TextLink, TextPage, TextSection } from "@/components/shared/TextPage";
import { env } from "@/lib/env";
import { SITE_NAME, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Privacy Policy",
  description: `What ${SITE_NAME} stores about you, who else sees it, and how to have it removed.`,
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <TextPage
      title="Privacy Policy"
      intro="You can read everything here without an account. We don't show ads, don't use analytics or tracking tools, and don't sell your information."
      updated="23 December 2026"
    >
      <TextSection title="What we keep">
        <ul>
          <li>
            <strong>If you create an account:</strong> your email address, your name and picture
            if you add them, when you joined and last signed in, and your password in a scrambled form that we
            can&apos;t read back.
          </li>
          <li>
            <strong>If you review a film:</strong> your review, star rating and name. These are
            public. Without a name, your review is signed &ldquo;TCU reader&rdquo;. We never show
            your email address.
          </li>
          <li>
            <strong>If you vote, answer a quiz or send a birthday wish:</strong> your choice, with
            your account number or a random number from a cookie. Only the totals are shown.
          </li>
          <li>
            <strong>To stop misuse:</strong> your internet (IP) address is checked when you sign in,
            sign up or vote, to limit repeated attempts. We don&apos;t save it in our
            database.
          </li>
        </ul>
        <p>
          The companies that host the site and its database, and that send our password reset
          emails, process this information for us. They may keep technical logs.
        </p>
      </TextSection>

      <TextSection title="Other companies your browser contacts">
        <ul>
          <li>
            <strong>Pictures</strong> load straight from TMDB, YouTube, Spotify and the news sites
            we link to. Like any website you visit, they can see your IP address.
          </li>
          <li>
            <strong>Videos</strong> play in YouTube&apos;s player, and we find them using YouTube
            API Services. By playing one you agree to{" "}
            <TextLink href="https://www.youtube.com/t/terms">YouTube&apos;s Terms of Service</TextLink>
            , and{" "}
            <TextLink href="https://policies.google.com/privacy">Google&apos;s privacy policy</TextLink>{" "}
            applies.
          </li>
          <li>
            <strong>Share buttons</strong> only contact WhatsApp, Telegram, X or Facebook if you
            choose one.
          </li>
        </ul>
        <p>We don&apos;t send any of them your name, email address or activity here.</p>
      </TextSection>

      <TextSection title="Cookies">
        <p>
          We use two, and only when you sign in or take part. See the{" "}
          <TextLink href="/cookies">Cookie Policy</TextLink>.
        </p>
      </TextSection>

      <TextSection title="Your choices">
        <ul>
          <li>
            Change your name or picture on your{" "}
            <TextLink href="/account">account page</TextLink>.
          </li>
          <li>Edit or delete your reviews on the film&apos;s page.</li>
          {env.CONTACT_EMAIL ? (
            <li>
              Ask us for a copy of your information, or to delete your account, at the address
              below. Deleting it also deletes your reviews. Past votes stay in the totals, but are no
              longer tied to you.
            </li>
          ) : null}
        </ul>
        <p>We keep your account until you ask us to delete it.</p>
      </TextSection>

      <TextSection title="Changes">
        <p>If this policy changes, we&apos;ll update this page and the date at the top.</p>
      </TextSection>

      <ContactSection>Questions, or a request about your information?</ContactSection>
    </TextPage>
  );
}
