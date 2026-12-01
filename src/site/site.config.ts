import type { SiteConfig } from "jim-learn/kit/config"

/*
 * Everything that names this course. jim-learn/kit (the shell, pages, account, build and scripts) reads its
 * brand, addresses and storage keys from here.
 *
 * vite.config.ts and the kit's Node scripts load it directly, so it imports nothing but a type.
 */
export const SITE = {
  name: "Headroom",
  /** Where the built site will live. No trailing slash. */
  origin: "https://headroom.linjiejim.com",
  title: "Headroom · 交互式系统设计课",
  description: "Headroom：用能拖、能调、数值真算的小模型学系统设计。排队、缓存、重试、复制、分片，讲为什么要它、什么时候需要、代价是什么。",
  /** 1200 × 630, made by `npx jim-learn-og site` */
  image: "/og.png",
  /** Prefix for localStorage / sessionStorage keys ("headroom:done"), so courses on one origin never mix. */
  storageKey: "headroom",
  /** This site's id in the shared account service (jim-learn's courses.ts). */
  accountApp: "headroom",
  repo: "https://github.com/linjiejim/headroom",
  author: { name: "Jim Lin", url: "https://jimlin.me" },
  /**
   * The brand mark's stroke, drawn on a filled 24 × 24 rounded square (the kit's BrandMark, public/favicon.svg,
   * share cards): a load gauge with the needle near 70%; the rest of the dial is the headroom.
   */
  mark: "M4.5 15.5A7.5 7.5 0 0 1 19.5 15.5M12 15.5L15.5 10.5",
  /** `npm run dev`. Ohmwork uses 5273; every course in the series gets its own. */
  devPort: 5283,
  /** English works at /en/… in development; it is built and offered once its text is written. */
  published: { en: false },
} satisfies SiteConfig
