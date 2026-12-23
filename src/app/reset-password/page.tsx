import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { requireLoggedOutUser, verifyPasswordResetToken } from "@/lib/auth";
import { privatePageMetadata } from "@/lib/seo";

export const metadata = {
  ...privatePageMetadata("Reset Password"),
  // The link in the address bar is secret, so other sites must not see it.
  referrer: "no-referrer" as const,
};

interface ResetPasswordPageProps {
  searchParams?: {
    token?: string | string[];
  };
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  await requireLoggedOutUser();

  const tokenParam = Array.isArray(searchParams?.token)
    ? searchParams?.token[0]
    : searchParams?.token;
  const token = tokenParam ?? "";
  const tokenValid = token ? Boolean(await verifyPasswordResetToken(token)) : false;

  return (
    <AuthPageShell
      eyebrow="Password recovery"
      title="Reset password"
      description="Choose a new password. You'll be signed out on your other devices."
    >
      <ResetPasswordForm token={token} tokenValid={tokenValid} />
    </AuthPageShell>
  );
}
