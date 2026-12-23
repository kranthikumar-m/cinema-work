import { ContactSection, TextLink, TextPage, TextSection } from "@/components/shared/TextPage";
import { env } from "@/lib/env";
import { SITE_NAME, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Terms of Service",
  description: `The rules for using ${SITE_NAME}, posting reviews, and relying on its figures.`,
  path: "/terms",
});

export default function TermsPage() {
  return (
    <TextPage
      title="Terms of Service"
      intro={`By using ${SITE_NAME}, you agree to these terms. If you don't agree with them, please don't use the site.`}
      updated="23 December 2026"
    >
      <TextSection title="The information here">
        <p>
          We gather film information from many places and try to keep it right, but we can&apos;t
          promise it is complete, current or correct. Release dates move, and box office figures are
          trade estimates. Please don&apos;t rely on them for business or investment decisions.{" "}
          <TextLink href="/about#box-office">How the figures work</TextLink>.
        </p>
      </TextSection>

      <TextSection title="Your account">
        <ul>
          <li>Give a working email address, and keep your password to yourself.</li>
          <li>You are responsible for what is done through your account.</li>
          <li>If you are under 18, ask a parent or guardian before creating one.</li>
        </ul>
      </TextSection>

      <TextSection title="Reviews">
        <p>Your review stays yours. By posting it, you let us show it on this site. Please don&apos;t:</p>
        <ul>
          <li>post abuse, threats, or attacks on people for who they are</li>
          <li>post someone&apos;s private information, or pretend to be someone else</li>
          <li>post spam, ads, pirated links, or work copied from others</li>
          <li>vote or review through several accounts, or with automated tools</li>
        </ul>
        <p>We may hide reviews that break these rules, and close accounts that keep doing so.</p>
      </TextSection>

      <TextSection title="Other people's work">
        <p>
          Posters, photos, videos, music, lyrics and news stories belong to their owners, and we
          name our <TextLink href="/about#sources">sources</TextLink>. Don&apos;t reuse that
          material without the owner&apos;s permission.
          {env.CONTACT_EMAIL
            ? " If something here is yours and you want it credited differently or removed, tell us at the address below."
            : null}
        </p>
        <p>
          Videos use YouTube, so{" "}
          <TextLink href="https://www.youtube.com/t/terms">YouTube&apos;s Terms of Service</TextLink>{" "}
          apply when you play them. We don&apos;t control the other sites we link to.
        </p>
      </TextSection>

      <TextSection title="Using the site fairly">
        <p>
          Don&apos;t try to break into the site, overload it, or copy large parts of it with
          automated tools.
        </p>
      </TextSection>

      <TextSection title="Our responsibility">
        <p>
          The site is free and provided as it is. We may change it or take it down at any time. As
          far as the law allows, we aren&apos;t responsible for losses that come from using it.
        </p>
      </TextSection>

      <TextSection title="Changes">
        <p>
          We may update these terms, and will change the date at the top when we do. Your use of the
          site afterwards means you accept the new version.
        </p>
      </TextSection>

      <ContactSection>Questions about these terms?</ContactSection>
    </TextPage>
  );
}
