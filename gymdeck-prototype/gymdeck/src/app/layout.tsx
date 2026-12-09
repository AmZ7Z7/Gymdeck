import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import { Analytics } from "@vercel/analytics/next";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/600-italic.css";
import "@fontsource/barlow-condensed/700-italic.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/barlow-condensed/700.css";
import "./globals.css";
import "./card-fx.css";

const DESCRIPTION = "Le jeu de cartes à collectionner de la muscu : chaque séance validée te rapporte un booster de 5 cartes. Gratuit, sur téléphone.";

export const metadata: Metadata = {
  metadataBase: new URL("https://gymdeck.fr"),
  title: { default: "GymDeck — Ta séance, ton booster.", template: "%s · GymDeck" },
  description: DESCRIPTION,
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png?v=2", apple: "/apple-touch-icon.png?v=2" },
  appleWebApp: { capable: true, title: "GymDeck", statusBarStyle: "black-translucent" },
  // aperçu quand le lien est partagé (messageries, réseaux sociaux, CV)
  openGraph: { type: "website", siteName: "GymDeck", title: "GymDeck — Ta séance, ton booster.", description: DESCRIPTION, locale: "fr_FR", images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "GymDeck" }] },
  twitter: { card: "summary", title: "GymDeck — Ta séance, ton booster.", description: DESCRIPTION, images: ["/icon-512.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070a12",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  preload("/assets/ui/booster.webp", { as: "image" });
  return (
    <html lang="fr">
      {/* fx2 : visuels des cartes selon la rareté, version validée le 9 déc. 2026 (src/app/card-fx.css) */}
      <body className="fx2">
        {children}
        {/* statistiques de visite Vercel (sans cookie) */}
        <Analytics />
      </body>
    </html>
  );
}
