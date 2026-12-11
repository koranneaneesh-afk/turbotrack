import type { Metadata } from "next";
import LaunchGame from "@/components/LaunchGame";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Play",
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/play" },
  openGraph: { type: "website", url: "/play", siteName: SITE_NAME, title: `Play | ${SITE_NAME}`, description: SITE_DESCRIPTION, locale: "en_US" },
};

/** This deployment opens the official game: a clone carries no cars or circuits (see LaunchGame). */
export default function PlayPage() {
  return <LaunchGame />;
}
