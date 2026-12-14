import type { MetadataRoute } from "next";

/**
 * The web app manifest, served at /manifest.webmanifest.
 *
 * A route handler instead of app/manifest.ts on purpose: with manifest.ts, Next.js writes the <link rel="manifest">
 * itself and only adds crossOrigin="use-credentials" on Vercel previews. Browsers fetch a manifest WITHOUT cookies
 * by default, so behind a gate that needs a cookie (the public site's ngrok "Visit Site" page) the manifest came back
 * as an HTML page and Add to Home Screen broke. The root layout writes the link with use-credentials instead.
 */
function manifest(): MetadataRoute.Manifest {
  return {
    name: "Atelier",
    short_name: "Atelier",
    description: "Your wardrobe, a 3D you, and three looks for every occasion.",
    id: "/",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f3f4f6",
    theme_color: "#f3f4f6",
    categories: ["lifestyle", "shopping"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Today's looks", url: "/today" },
      { name: "Add a piece", url: "/add" },
      { name: "Wardrobe", url: "/wardrobe" },
    ],
  };
}

export function GET() {
  return new Response(JSON.stringify(manifest()), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
