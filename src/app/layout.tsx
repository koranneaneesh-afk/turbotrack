import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { withBasePath } from "@/lib/base-path";
import { buildIdFromEnv } from "@/lib/build-id";
import { I18nProvider } from "@/i18n/I18nProvider";
import { LauncherHeartbeat } from "@/components/launcher/LauncherHeartbeat";
import { AUTHOR_PROFILES, DOCS_URL, REPO_URL, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, SUBREDDIT_URL } from "@/lib/site";

// Display font: Orbitron for a GT/endurance telemetry feel.
const displayFont = localFont({
  src: "./fonts/orbitron-variable.woff2",
  weight: "400 900",
  variable: "--font-chakra",
  display: "swap",
});

const BUILD_ID = buildIdFromEnv();

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "sim racing",
    "racing simulator",
    "browser racing game",
    "free racing game",
    "open source racing game",
    "motorsport simulator",
    "GT car",
    "GT3",
    "endurance racing",
    "force feedback",
    "WebGL",
  ],
  authors: [{ name: "KhazP", url: "https://github.com/KhazP" }],
  creator: "KhazP",
  category: "games",
  alternates: { canonical: "/", types: { "application/rss+xml": [{ url: "/feed.xml", title: "Turbotrack: What's new" }] } },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  ...(BUILD_ID ? { other: { "lc-build": BUILD_ID } } : {}),
  icons: {
    icon: [
      { url: withBasePath("/branding/turbotrack-mark.svg?v=2"), type: "image/svg+xml" },
      { url: withBasePath("/favicon.ico?v=2"), sizes: "16x16 32x32 48x48" },
    ],
    apple: [{ url: withBasePath("/branding/apple-touch-icon.png?v=2"), sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#08090D",
  colorScheme: "dark",
  viewportFit: "cover",
};

const AUTHOR = {
  "@type": "Person",
  "@id": `${SITE_URL}/#author`,
  name: "KhazP",
  alternateName: "Alp Yalay",
  url: "https://github.com/KhazP",
  sameAs: AUTHOR_PROFILES,
};
const WEBSITE = {
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  description: SITE_DESCRIPTION,
  inLanguage: "en",
  publisher: { "@id": AUTHOR["@id"] },
  about: { "@id": `${SITE_URL}/#game` },
};
const GAME = {
  "@type": ["VideoGame", "WebApplication"],
  "@id": `${SITE_URL}/#game`,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  description: SITE_DESCRIPTION,
  image: `${SITE_URL}/opengraph-image.jpg`,
  applicationCategory: "GameApplication",
  genre: ["Racing", "Simulation", "Sim racing"],
  gamePlatform: "Web browser",
  operatingSystem: "Any (runs in a WebGL2 browser)",
  playMode: ["SinglePlayer", "MultiPlayer"],
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  license: "https://www.gnu.org/licenses/agpl-3.0.html",
  codeRepository: REPO_URL,
  sameAs: [REPO_URL, DOCS_URL, SUBREDDIT_URL],
  author: { "@id": AUTHOR["@id"] },
  publisher: { "@id": AUTHOR["@id"] },
};
const jsonLd = { "@context": "https://schema.org", "@graph": [WEBSITE, GAME, AUTHOR] };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${displayFont.variable} antialiased`}>
      <body className="bg-lc-void text-lc-chalk antialiased">
        <I18nProvider>
          <LauncherHeartbeat />
          {children}
        </I18nProvider>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </body>
    </html>
  );
}
