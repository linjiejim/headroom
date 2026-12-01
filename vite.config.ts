import path from "node:path"
import { configDefaults, defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import mdx from "@mdx-js/rollup"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import rehypeKatex from "rehype-katex"
import { sitePages } from "jim-learn/kit/vite"
import { seo } from "./src/site/seo.ts"
import { SITE } from "./src/site/site.config.ts"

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
