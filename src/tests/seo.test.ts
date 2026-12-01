/**
 * Every lesson and chapter has a page of its own for search and share cards; the
 * build's HTML rewrite keeps working on the real index.html; unknown URLs stay out of search;
 * every written page's share card is drawn and current. The machinery is jim-learn/kit's
 * (createSeo, sitePages, jim-learn-og); these check it against this course.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { CHAPTERS, LESSONS, chapterPath, lessonPath } from "@/curriculum/curriculum"
import { staleOgCards } from "jim-learn/kit/testing"
import { NOT_FOUND_TITLE, SITE, SITE_PAGES, pageHtml, pageMeta, seo, sitemapXml } from "@/site/seo"

const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, "../../index.html"), "utf8")

describe("site pages", () => {
  it("lists every lesson and chapter, plus the reference pages", () => {
    const paths = new Set(SITE_PAGES.map((p) => p.path))
    for (const l of LESSONS) expect(paths, l.key).toContain(lessonPath(l.key))
    for (const c of CHAPTERS) expect(paths, c.id).toContain(chapterPath(c.id))
    for (const p of ["/", "/reference", "/glossary"]) expect(paths).toContain(p)
    expect(paths.size).toBe(SITE_PAGES.length)
  })

  it("gives every page its own title and a description", () => {
    expect(new Set(SITE_PAGES.map((p) => p.title)).size).toBe(SITE_PAGES.length)
    for (const p of SITE_PAGES) {
      expect(p.title, p.path).toContain(SITE.name)
      expect(p.description.length, p.path).toBeGreaterThan(10)
    }
  })

  it("names a lesson after itself", () => {
    expect(pageMeta("/learn/queueing/utilization")?.title).toBe("利用率与等待：80% 那条线 · Headroom")
    expect(pageMeta("/learn/queueing/utilization/")?.title).toBe("利用率与等待：80% 那条线 · Headroom")
    expect(pageMeta("/learn/queueing/nope")).toBeUndefined()
  })
})

describe("page HTML", () => {
  it("retitles the real index.html with canonical URL and share card", () => {
    const html = pageHtml(indexHtml, pageMeta("/learn/queueing/utilization"))
    expect(html).toContain("<title>利用率与等待：80% 那条线 · Headroom</title>")
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/<meta name="description"/g)).toHaveLength(1)
    expect(html).toContain(`<link rel="canonical" href="${SITE.origin}/learn/queueing/utilization" />`)
    // the lesson's own card, drawn from the kit's template (npx jim-learn-og cards)
    expect(html).toContain(`<meta property="og:image" content="${SITE.origin}/og/learn/queueing/utilization.png" />`)
    expect(html).toContain('<html lang="zh-CN">')
    expect(html).toContain('<meta property="og:type" content="article" />')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).not.toContain("noindex")
  })

  it("keeps the 404 fallback out of search and points it nowhere", () => {
    const html = pageHtml(indexHtml, undefined)
    expect(html).toContain(`<title>${NOT_FOUND_TITLE}</title>`)
    expect(html).toContain('<meta name="robots" content="noindex" />')
    expect(html).not.toContain("canonical")
    expect(html).not.toContain("og:url")
  })

  it("escapes text that would break an attribute", () => {
    const html = pageHtml(indexHtml, { path: "/x", locale: "zh", title: 'A "B" <C> & D', description: 'say "hi" & <go>' })
    expect(html).toContain("<title>A &quot;B&quot; &lt;C&gt; &amp; D</title>")
    expect(html).toContain('content="say &quot;hi&quot; &amp; &lt;go&gt;"')
  })

  it("fails the build loudly if index.html stops matching", () => {
    const lesson = pageMeta("/learn/queueing/utilization")
    expect(() => pageHtml("<html><head></head></html>", lesson)).toThrow(/index\.html/)
    // a formatter turning " />" into ">" would otherwise ship the home description on every page
    expect(() => pageHtml(indexHtml.replace(/(<meta name="description" content="[^"]*") \/>/, "$1>"), lesson)).toThrow(/description/)
  })

  it("puts text in as written, with no replacement patterns", () => {
    const html = pageHtml(indexHtml, { path: "/x", locale: "zh", title: "a $& b $' c", description: "d $$ e $` f" })
    expect(html).toContain("<title>a $&amp; b $' c</title>")
    expect(html).toContain('content="d $$ e $` f"')
  })

  it("keeps index.html's own title and description the same as the built home page's", () => {
    // vite dev serves index.html as written; the build rewrites it from SITE
    expect(indexHtml).toContain(`<title>${SITE.title}</title>`)
    expect(indexHtml).toContain(`<meta name="description" content="${SITE.description}" />`)
  })

  it("lists every page in the sitemap", () => {
    const xml = sitemapXml()
    expect(xml.match(/<url>/g)).toHaveLength(SITE_PAGES.length)
    expect(xml).toContain(`<loc>${SITE.origin}/learn/queueing/utilization</loc>`)
  })

  it("keeps a lesson that is still being written out of search, sharing the site's card", () => {
    const html = pageHtml(indexHtml, pageMeta("/learn/cases/chat"), { noindex: true })
    expect(html).toContain('<meta name="robots" content="noindex" />')
    expect(html).toContain("<title>聊天 · Headroom</title>")
    expect(html).toContain("og:title")
    expect(html).toContain(`<meta property="og:image" content="${SITE.origin}${SITE.image}" />`)
  })

  it("builds only the Chinese pages while English isn't published", () => {
    expect(SITE_PAGES.every((p) => p.locale === "zh")).toBe(true)
    // the English pages are named all the same, for the tab title in development
    expect(pageMeta("/en/learn/queueing/utilization")?.title).toBe("利用率与等待：80% 那条线 · Headroom")
  })
})

describe("share cards", () => {
  it("has every written page's card drawn and current (npx jim-learn-og cards)", () => {
    expect(staleOgCards({ root: path.resolve(import.meta.dirname, "../.."), seo })).toEqual([])
  })
})
