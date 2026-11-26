import SectionHome from "../../components/SectionHome";

export const metadata = { title: "Bollywood | YMCINEMA", description: "Trending Bollywood, classic Hindi cinema, latest releases and genres on YMCINEMA." };

export default function Page({ searchParams }) {
  return <SectionHome section="bollywood" searchParams={searchParams} />;
}
