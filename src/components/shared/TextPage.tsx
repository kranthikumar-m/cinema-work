import type { ReactNode } from "react";
import Link from "next/link";
import { env } from "@/lib/env";

interface TextPageProps {
  title: string;
  intro: ReactNode;
  updated?: string;
  children: ReactNode;
}

const LINK =
  "text-[var(--color-accent)] underline-offset-4 hover:text-[var(--color-accent-strong)] hover:underline";

/** Layout for pages that are mostly reading: About, Privacy, Terms, Cookies. */
export function TextPage({ title, intro, updated, children }: TextPageProps) {
  return (
    <div className="app-page-shell py-10 md:py-14">
      <article className="max-w-[44rem]">
        <h1 className="font-[family-name:var(--font-heading)] text-3xl font-bold text-[var(--color-text)] sm:text-4xl">
          {title}
        </h1>
        <p className="mt-4 text-lg leading-8 text-[#d8ddee]">{intro}</p>
        {updated ? (
          <p className="mt-3 text-sm text-[var(--color-muted)]">Last updated {updated}</p>
        ) : null}
        <div className="mt-10 space-y-9">{children}</div>
      </article>
    </div>
  );
}

export function TextSection({
  id,
  title,
  children,
}: {
  id?: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-[112px] lg:scroll-mt-6">
      <h2 className="font-[family-name:var(--font-heading)] text-xl font-bold text-[var(--color-text)]">
        {title}
      </h2>
      <div className="mt-3 space-y-3 leading-7 text-[var(--color-muted-strong)] [&_li]:pl-1 [&_strong]:font-semibold [&_strong]:text-[var(--color-text)] [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5 [&_ul]:marker:text-[var(--color-accent)]">
        {children}
      </div>
    </section>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return /^https?:/.test(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  ) : (
    <Link href={href} className={LINK}>
      {children}
    </Link>
  );
}

/** A "Contact" section; left out until CONTACT_EMAIL is set. */
export function ContactSection({ children }: { children: ReactNode }) {
  if (!env.CONTACT_EMAIL) return null;
  return (
    <TextSection id="contact" title="Contact">
      <p>
        {children} Write to{" "}
        <a href={`mailto:${env.CONTACT_EMAIL}`} className={LINK}>
          {env.CONTACT_EMAIL}
        </a>
        .
      </p>
    </TextSection>
  );
}
