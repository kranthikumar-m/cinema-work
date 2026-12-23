import { ContactSection, TextLink, TextPage, TextSection } from "@/components/shared/TextPage";
import { SITE_NAME, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Cookie Policy",
  description: `The two cookies ${SITE_NAME} uses, when they are set, and how to remove them.`,
  path: "/cookies",
});

const COOKIES = [
  {
    name: "tcu_session",
    purpose: "Keeps you signed in.",
    when: "When you sign in",
    lasts: "30 days, or until you sign out",
  },
  {
    name: "tcu_voter",
    purpose:
      "A random number that remembers your votes, quiz answers and birthday wishes, so each counts once.",
    when: "When you first vote, answer or send a wish while signed out",
    lasts: "1 year",
  },
];

export default function CookiesPage() {
  return (
    <TextPage
      title="Cookie Policy"
      intro="You can browse this site without getting any cookies from us. We use two, only when you sign in or take part, and none for ads or tracking."
      updated="23 December 2026"
    >
      <TextSection title="The cookies we use">
        <div className="space-y-3">
          {COOKIES.map((cookie) => (
            <div key={cookie.name} className="rounded-xl border border-[var(--color-border)] p-4">
              <h3 className="font-mono text-sm font-semibold text-[var(--color-accent)]">
                {cookie.name}
              </h3>
              <p className="mt-1 text-[var(--color-text)]">{cookie.purpose}</p>
              <dl className="mt-2 grid gap-x-3 text-sm sm:grid-cols-[4rem_1fr]">
                <dt className="text-[var(--color-muted)]">Set</dt>
                <dd>{cookie.when}</dd>
                <dt className="text-[var(--color-muted)]">Lasts</dt>
                <dd>{cookie.lasts}</dd>
              </dl>
            </div>
          ))}
        </div>
      </TextSection>

      <TextSection title="YouTube">
        <p>
          Trailers and songs play in YouTube&apos;s own player. When you open one, YouTube may set
          its own cookies, under{" "}
          <TextLink href="https://policies.google.com/privacy">Google&apos;s privacy policy</TextLink>.
        </p>
      </TextSection>

      <TextSection title="Removing or blocking them">
        <p>
          You can delete or block cookies in your browser&apos;s settings. The site still works, but
          you can&apos;t stay signed in, and your votes won&apos;t be remembered on that device.
        </p>
        <p>
          Our <TextLink href="/privacy">Privacy Policy</TextLink> covers the other information we
          keep.
        </p>
      </TextSection>

      <ContactSection>Questions about cookies?</ContactSection>
    </TextPage>
  );
}
