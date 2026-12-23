import { redirect } from "next/navigation";
import { privatePageMetadata } from "@/lib/seo";

export const metadata = privatePageMetadata("Admin Log In");

export default function AdminLoginPage() {
  redirect("/login?next=/admin");
}
