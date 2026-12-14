import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono, Public_Sans } from "next/font/google";
import { THEME_COLOR, THEME_SCRIPT } from "@/components/shell/theme";
import { ThemeSync } from "@/components/shell/use-theme";
import "./globals.css";

/** Display: Archivo, a heavy grotesk (used at 700–800), variable with a width axis (DESIGN.md "Type"). */
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"], display: "swap" });
/** Text: Public Sans, a neutral sans, variable weight. */
const publicSans = Public_Sans({ variable: "--font-public-sans", subsets: ["latin"], display: "swap" });
/** Mono: JetBrains Mono, only for figures, numerals, metadata and HUD labels. */
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Atelier",
  description: "Your wardrobe and a stylist that dresses you from it.",
  applicationName: "Atelier",
  appleWebApp: { capable: true, title: "Atelier", statusBarStyle: "black" },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  // Browser chrome follows the room. An explicit theme choice adds a meta that wins over this pair (THEME_SCRIPT).
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
  ],
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * Theme: no data-theme by default, so the CSS follows prefers-color-scheme. A stored choice (cookie) is applied by
 * the inline script while the HTML parses, before first paint; read in the script, not with cookies(), so routes
 * stay prerenderable under cacheComponents. suppressHydrationWarning: the script sets data-theme before React
 * hydrates. See node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${publicSans.variable} ${jetbrains.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* use-credentials: sends cookies with the manifest fetch (see app/manifest.webmanifest/route.ts). */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body className="min-h-full bg-canvas font-sans text-ink">
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
