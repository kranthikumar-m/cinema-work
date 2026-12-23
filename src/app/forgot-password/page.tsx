import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { requireLoggedOutUser } from "@/lib/auth";
import { privatePageMetadata } from "@/lib/seo";

export const metadata = privatePageMetadata("Forgot Password");

interface ForgotPasswordPageProps {
  searchParams?: {
    next?: string | string[];
  };
}

export default async function ForgotPasswordPage({
  searchParams,
}: ForgotPasswordPageProps) {
  await requireLoggedOutUser();

  const nextParam = Array.isArray(searchParams?.next)
    ? searchParams?.next[0]
    : searchParams?.next;

  const nextPath =
    nextParam?.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : undefined;

  return (
    <AuthPageShell
      eyebrow="Password recovery"
      title="Forgot password"
      description="Enter the email address you signed up with, and we'll send you a link to choose a new password."
    >
      <ForgotPasswordForm nextPath={nextPath} />
    </AuthPageShell>
  );
}
