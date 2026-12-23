import { NewsList } from "@/components/news/NewsList";
import { getTeluguNews } from "@/services/telugu-news";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Telugu Cinema News",
  description:
    "The latest Tollywood news from Gulte, 123telugu and TeluguOne in one place.",
  path: "/news",
});
export const revalidate = 1800;

export default async function NewsPage() {
  const items = await getTeluguNews("news", 36);
  return <NewsList title="Latest News" items={items} />;
}
