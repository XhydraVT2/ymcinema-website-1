import "./globals.css";
import { Outfit } from "next/font/google";
import Navbar from "../components/Navbar";
import YmViewerProfiles from "../components/YmViewerProfiles";
import AmbientBackdrop from "../components/AmbientBackdrop";

const font = Outfit({ subsets: ["latin"], display: "swap" });

export const metadata = {
  title: "YMCINEMA – Bollywood & Hollywood Movie Discovery",
  description: "Discover the latest and classic Bollywood movies, plus Hollywood films and TV series. Data from TMDB.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={font.className}>
        <YmViewerProfiles enabled={process.env.YM_PRIVATE_ACCESS_ENABLED === "true"}>
          <AmbientBackdrop />
          <Navbar viewerProfilesEnabled={process.env.YM_PRIVATE_ACCESS_ENABLED === "true"} />
          {children}
          <footer className="ymc-footer"><span>YMCINEMA</span></footer>
        </YmViewerProfiles>
      </body>
    </html>
  );
}
