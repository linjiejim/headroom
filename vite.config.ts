import fs from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"
import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import mdx from "@mdx-js/rollup"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import rehypeKatex from "rehype-katex"
import { SITE_PAGES, pageHtml, sitemapXml } from "./src/site/seo.ts"
import { SITE } from "./src/site/site.config.ts"

/**
 * One HTML file per page, so a deep link answers 200 with its own title and share card
 * instead of falling through to 404.html. /learn/queueing/utilization → learn/queueing/utilization.html,
 * which GitHub Pages serves without the extension and ahead of a same-named directory.
 * <path>/index.html as well, so the same URL with a trailing slash also answers 200.
 */
function sitePages(): Plugin {
  return {
    name: "site-pages",
    apply: "build",
    writeBundle({ dir }) {
      // without these files every deep link is GitHub's bare 404: never skip quietly
      if (!dir) throw new Error("site-pages: the build has no output directory")
      const shell = fs.readFileSync(path.join(dir, "index.html"), "utf8")
      const write = (file: string, html: string) => {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
        fs.writeFileSync(path.join(dir, file), html)
      }
      // a lesson listed in the curriculum whose text isn't written yet: the page answers, but stays out of search
      const draft = (p: string) => p.startsWith("/learn/") && p.split("/").length === 4 && !fs.existsSync(path.join(import.meta.dirname, "src/content", `${p.slice(7)}.mdx`))
      for (const page of SITE_PAGES) {
        const html = pageHtml(shell, page, { noindex: draft(page.path) })
        if (page.path === "/") {
          write("index.html", html)
          continue
        }
        write(`${page.path.slice(1)}.html`, html)
        write(`${page.path.slice(1)}/index.html`, html)
      }
      write("404.html", pageHtml(shell, undefined))
      write("sitemap.xml", sitemapXml(SITE_PAGES.filter((p) => !draft(p.path))))
    },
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
    sitePages(),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // strict: the film and share-card scripts expect this port, and a second course's dev server must not take it
  server: { port: SITE.devPort, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["src/tests/setup.ts"],
    css: false,
  },
})
