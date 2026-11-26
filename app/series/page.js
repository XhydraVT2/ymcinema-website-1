import SectionHome from "../../components/SectionHome";

export const metadata = { title: "Hindi Series | YMCINEMA", description: "Discover Hindi web series and TV dramas on YMCINEMA." };

export default function Page({ searchParams }) {
  return <SectionHome section="series" searchParams={searchParams} />;
}
