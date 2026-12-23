import { privatePageMetadata } from "@/lib/seo";
import { SearchClient } from "./search-client";

export const metadata = privatePageMetadata("Search");
export const dynamic = "force-dynamic";

export default function SearchPage() {
  return <SearchClient />;
}
