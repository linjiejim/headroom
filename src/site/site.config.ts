/*
 * Everything that names this course. The shared base (src/site, src/auth, src/films, src/curriculum/progress.ts,
 * vite.config.ts, scripts/) reads its brand from here, so the same files can serve every course in the series:
 * copying the base into a new course means editing this file, not hunting for "Headroom" across the tree.
 *
 * vite.config.ts and the Node scripts load it directly, so it imports nothing.
 */
export const SITE = {
  name: "Headroom",
  /** Where the built site will live. No trailing slash. */
  origin: "https://headroom.linjiejim.com",
  title: "Headroom · 交互式系统设计课",
  description: "Headroom：用能拖、能调、数值真算的小模型学系统设计。排队、缓存、重试、复制、分片，讲为什么要它、什么时候需要、代价是什么。",
  /** 1200 × 630, made by scripts/og-image.mjs */
  image: "/og.png",
  /** Prefix for localStorage / sessionStorage keys ("headroom:done"), so courses on one origin never mix. */
  storageKey: "headroom",
  /** This site's id in the shared account service (worker/README.md, [vars.APPS] in the deployed wrangler.toml). */
  accountApp: "headroom",
  repo: "https://github.com/linjiejim/headroom",
  author: { name: "Jim Lin", url: "https://jimlin.me" },
  /**
   * The brand mark's stroke, drawn on a filled 24 × 24 rounded square (src/site/Shell.tsx BrandMark,
   * public/favicon.svg, scripts/og-image.mjs): a load gauge with the needle near 70%; the rest of the dial is the headroom.
   */
  mark: "M4.5 15.5A7.5 7.5 0 0 1 19.5 15.5M12 15.5L15.5 10.5",
  /** `npm run dev`. Ohmwork uses 5273; every course in the series gets its own. */
  devPort: 5283,
  /** `npm run dev:worker`, the local account service. Ohmwork's runs on 8787. */
  accountDevPort: 8797,
} as const
