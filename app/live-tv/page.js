import LiveTv from "./LiveTv";

export const metadata = {
  title: "Live TV · YMCINEMA",
  description: "Cricket-first live sports for YMCINEMA members.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function Page() {
  return <LiveTv />;
}
