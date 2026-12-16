import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// Keep old bookmarked links working without exposing the old provider tabs.
export default async function Page({params, searchParams}) {
  const {type, id} = await params;
  if (!["movie", "tv"].includes(type) || !/^[1-9]\d{0,8}$/.test(id)) notFound();
  const query = await searchParams || {};
  const episode = new URLSearchParams();
  if (type === "tv") {
    if (typeof query.season === "string") episode.set("season", query.season);
    if (typeof query.episode === "string") episode.set("episode", query.episode);
  }
  redirect(`/more-streams/${type}/${id}${episode.size ? "?" + episode.toString() : ""}`);
}
