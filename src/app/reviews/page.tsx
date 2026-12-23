import { NewsList } from "@/components/news/NewsList";
import { getTeluguNews } from "@/services/telugu-news";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Telugu Movie Reviews",
  description:
    "Reviews of the latest Telugu movies from leading critics.",
  path: "/reviews",
});
export const revalidate = 1800;

export default async function ReviewsPage() {
  const items = await getTeluguNews("review", 36);
  return <NewsList title="Movie Reviews" items={items} />;
}
