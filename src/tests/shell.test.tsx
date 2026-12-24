/**
 * Sidebar footer: one line linking the repo and the author. Top bar: one appearance icon that
 * switches between light and dark and follows the OS until someone picks.
 * The browser tab names the page you are on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { CourseProvider } from "jim-learn/kit"
import { TooltipProvider } from "jim-learn/kit/ui"
import { course } from "@/course"
import { Shell } from "@/site/Shell"
import { SITE } from "@/site/site.config"

const { author: AUTHOR, repo: REPO_URL } = SITE

let osDark = false
let osListeners: (() => void)[] = []
const original = window.matchMedia
/** Flip the OS appearance while the page is open, as the media query would report it. */
const setOs = (dark: boolean) =>
  act(() => {
    osDark = dark
    osListeners.forEach((l) => l())
  })

/** On a page that shows the sidebar: the home page folds it away. */
function renderShell(url = "/glossary") {
  return render(
    <TooltipProvider>
      <CourseProvider course={course}>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route element={<Shell />}>
              <Route path="en">
                <Route index element={<div>home</div>} />
                <Route path="*" element={<div>page</div>} />
              </Route>
              <Route index element={<div>home</div>} />
              <Route path="*" element={<div>page</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </CourseProvider>
    </TooltipProvider>,
  )
}

// the desktop logo row and the mobile top bar each carry one; CSS shows one of them
const toDark = () => screen.queryAllByRole("button", { name: "切换到深色" })
const toLight = () => screen.queryAllByRole("button", { name: "切换到浅色" })
/** The site currently shows this appearance (the icon offers the other one). */
const showing = () => (toLight().length > 0 ? "dark" : "light")

beforeEach(() => {
  localStorage.clear()
  document.documentElement.classList.remove("dark")
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("dark") ? osDark : false
    },
    media: query,
    addEventListener(_: string, l: () => void) {
      if (query.includes("dark")) osListeners.push(l)
    },
    removeEventListener(_: string, l: () => void) {
      osListeners = osListeners.filter((x) => x !== l)
    },
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

afterEach(() => {
  cleanup()
  window.matchMedia = original
  osDark = false
  osListeners = []
})

describe("sidebar footer", () => {
  it("is one line: the GitHub repo, then the author in small print, both in a new tab", () => {
    renderShell()
    const repo = screen.getByRole("link", { name: "GitHub" })
    expect(repo.getAttribute("href")).toBe(REPO_URL)
    expect(repo.getAttribute("target")).toBe("_blank")
    expect(repo.getAttribute("rel")).toContain("noreferrer")
    const author = screen.getByRole("link", { name: AUTHOR.name })
    expect(author.getAttribute("href")).toBe(AUTHOR.url)
    expect(author.getAttribute("target")).toBe("_blank")
    expect(author.getAttribute("rel")).toContain("noreferrer")
    // same row, reading "GitHub by Jim Lin"
    expect(repo.parentElement).toBe(author.parentElement?.parentElement)
    expect(repo.parentElement?.textContent?.replace(/\s+/g, " ").trim()).toBe(`GitHub by ${AUTHOR.name}`)
  })
})

describe("appearance", () => {
  it("is one icon in the logo row, left of the collapse button", () => {
    renderShell()
    const collapse = screen.getByRole("button", { name: "收起侧边栏" })
    const [desktop] = toDark()
    expect(desktop.parentElement).toBe(collapse.parentElement)
    expect(desktop.compareDocumentPosition(collapse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole("radiogroup")).toBeNull()
  })

  it("follows the OS when nothing has been picked", () => {
    osDark = true
    renderShell()
    expect(showing()).toBe("dark")
    expect(localStorage.getItem("appearance")).toBeNull()
  })

  it("keeps following the OS when it changes while the page is open", () => {
    renderShell()
    expect(showing()).toBe("light")
    setOs(true)
    expect(showing()).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(localStorage.getItem("appearance")).toBeNull()
  })

  it("keeps a stored pick when the OS changes later", () => {
    localStorage.setItem("appearance", "light")
    renderShell()
    setOs(true)
    expect(showing()).toBe("light")
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })

  it("remembers a pick that differs from the OS, and hands back to the OS when switching back to it", () => {
    osDark = false
    renderShell()
    expect(showing()).toBe("light")

    act(() => fireEvent.click(toDark()[0]))
    expect(localStorage.getItem("appearance")).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(showing()).toBe("dark")

    act(() => fireEvent.click(toLight()[0]))
    expect(localStorage.getItem("appearance")).toBeNull()
    expect(document.documentElement.classList.contains("dark")).toBe(false)
    expect(showing()).toBe("light")
  })
})

describe("page title", () => {
  it("names the page in the browser tab", () => {
    renderShell("/learn/queueing/utilization")
    expect(document.title).toBe("利用率与等待：80% 那条线 · Headroom")
  })

  it("says so when there is no such page", () => {
    renderShell("/learn/queueing/nope")
    expect(document.title).toBe("没有这个页面 · Headroom")
  })
})

describe("languages", () => {
  it("offers no language switch while English isn't published", () => {
    renderShell()
    expect(screen.queryByRole("button", { name: /EN/ })).toBeNull()
  })

  it("already works at /en in development: the kit's own words in English, the page in the tab", () => {
    renderShell("/en/learn/queueing/utilization")
    expect(screen.getAllByRole("button", { name: "Switch to dark" }).length).toBeGreaterThan(0)
    expect(document.documentElement.lang).toBe("en")
    // the lesson's words fall back to Chinese until curriculum.en.ts exists
    expect(document.title).toBe("利用率与等待：80% 那条线 · Headroom")
  })
})
