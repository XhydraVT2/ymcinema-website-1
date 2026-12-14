import { notFound } from "next/navigation";
import MkvDiagnostic from "../../components/MkvDiagnostic";

export const dynamic = "force-dynamic";
export const metadata = { title: "YMCINEMA · Safari playback diagnostic", robots: { index: false, follow: false } };
export default function Page() {
  if (process.env.YM_SAFARI_MKV_TRIAL_ENABLED !== "true") notFound();
  return <MkvDiagnostic />;
}
