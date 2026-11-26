import SectionHome from "../../components/SectionHome";

export const metadata = { title: "TV Shows | YMCINEMA", description: "Explore trending and acclaimed television series on YMCINEMA." };

export default function Page({ searchParams }) {
  return <SectionHome section="tv-shows" searchParams={searchParams} />;
}
