import SectionHome from "../../components/SectionHome";

export const metadata = { title: "Hollywood | YMCINEMA", description: "Hollywood blockbusters, classics and movie genres on YMCINEMA." };

export default function Page({ searchParams }) {
  return <SectionHome section="hollywood" searchParams={searchParams} />;
}
