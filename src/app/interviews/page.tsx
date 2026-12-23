import { NewsList } from "@/components/news/NewsList";
import { getTeluguNews } from "@/services/telugu-news";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Telugu Cinema Interviews",
  description:
    "Interviews with Telugu actors, directors and technicians.",
  path: "/interviews",
});
export const revalidate = 1800;

export default async function InterviewsPage() {
  const items = await getTeluguNews("interview", 36);
  return <NewsList title="Interviews" items={items} />;
}
