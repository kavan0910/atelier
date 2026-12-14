import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repo lives in iCloud-synced ~/Documents. iCloud renamed and evicted files in .next/ ("file 2.css"
  // conflict copies, missing chunks) under the running server, so pages loaded without CSS. iCloud skips any
  // folder ending in ".nosync", so build output goes there.
  // Live servers serve a release folder of their own (ATELIER_DIST_DIR=.releases.nosync/<stamp>, made by the deploy
  // script outside the repo), so a `next build`, e2e run or dev session here can never wipe the files a live server
  // is serving. Both names end in ".nosync" (or sit inside one) so iCloud leaves them alone.
  distDir: process.env.ATELIER_DIST_DIR || ".next.nosync",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
