import { NewsList } from "@/components/news/NewsList";
import { getTeluguNews } from "@/services/telugu-news";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Telugu Cinema Features",
  description:
    "Stories and features from the world of Telugu cinema.",
  path: "/features",
});
export const revalidate = 1800;

export default async function FeaturesPage() {
  const items = await getTeluguNews("feature", 36);
  return <NewsList title="Features" items={items} />;
}
