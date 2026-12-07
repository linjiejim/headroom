import path from "node:path"
import { configDefaults, defineConfig } from "vitest/config"
import type { Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import mdx from "@mdx-js/rollup"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import rehypeKatex from "rehype-katex"
import { sitePages } from "jim-learn/kit/vite"
import { seo } from "./src/site/seo.ts"
import { SITE } from "./src/site/site.config.ts"

/**
 * Cloudflare Web Analytics. CF_WEB_ANALYTICS ("domain=token", several joined by commas) is a
 * repository variable only the deploy build reads, so forks, local builds and previews ship no
 * beacon. The token is public (every page carries it): a variable, not a secret. The beacon loads
 * only on that domain or its subdomains.
 */
function cfWebAnalytics(spec = process.env.CF_WEB_ANALYTICS?.trim()): Plugin {
  const sites: Record<string, string> = {}
  for (const entry of spec ? spec.split(",") : []) {
    const [domain = "", token = ""] = entry.trim().split("=")
    if (!/^[a-z0-9.-]+$/.test(domain) || !/^[0-9a-f]{32}$/.test(token)) throw new Error(`CF_WEB_ANALYTICS: bad entry "${entry}"`)
    sites[domain] = token
  }
  const loader = `(function(m,h){for(var d in m)if(h===d||h.endsWith("."+d)){var s=document.createElement("script");s.defer=true;s.src="https://static.cloudflareinsights.com/beacon.min.js";s.setAttribute("data-cf-beacon",JSON.stringify({token:m[d]}));document.head.appendChild(s);return}})(${JSON.stringify(sites)},location.hostname)`
  return {
    name: "cf-web-analytics",
    apply: "build",
    transformIndexHtml: () => (Object.keys(sites).length ? [{ tag: "script", children: loader, injectTo: "head" }] : []),
  }
}

export default defineConfig({
  plugins: [
    // Lessons are MDX: prose + formulas ($…$ via KaTeX) + live React widgets.
    {
      enforce: "pre",
      ...mdx({
        remarkPlugins: [remarkGfm, remarkMath],
        rehypePlugins: [rehypeKatex],
        providerImportSource: "@mdx-js/react",
      }),
    },
    react(),
    tailwindcss(),
    // one HTML file per page (title, description, share card), 404.html and sitemap.xml; lessons not written yet stay out of search
    sitePages(seo, { root: import.meta.dirname }),
    cfWebAnalytics(),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // strict: the film and share-card scripts expect this port, and a second course's dev server must not take it
  server: { port: SITE.devPort, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["jim-learn/kit/testing/setup"],
    // the kit goes through Vite like the tests do, so both import one react-router (and one React context)
    server: { deps: { inline: ["jim-learn"] } },
    css: false,
    // worktrees under .claude/ carry their own copy of src/tests and node_modules: running those here fails on a second React
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
  },
})
