/** The home page's opening: each press makes the server a little busier, and the wait follows S / (1 − ρ). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { renderInCourse } from "jim-learn/kit/testing"
import { course } from "@/course"
import { HomePage } from "@/site/HomePage"
import { mm1 } from "@/lab"

const open = async () => {
  renderInCourse(<HomePage />, { course, url: "/" })
  await vi.waitFor(() => expect(screen.getByText("0.5 秒")).toBeTruthy(), { timeout: 10_000 })
}

describe("home page", () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] }))
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it("goes from 80% to 99% busy in three presses, the wait as the queueing lesson computes it, and starts over", async () => {
    await open()
    for (const [press, busy, wait] of [
      ["再忙一点", 0.9, "1.0 秒"],
      ["再忙一点点", 0.95, "2.0 秒"],
      ["再挤 4%", 0.99, "10 秒"],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: press }))
      await act(() => vi.advanceTimersByTimeAsync(1200))
      expect(screen.getByText(wait)).toBeTruthy()
      expect(parseFloat(wait)).toBeCloseTo(mm1(busy / 0.1, 0.1).W, 5)
      expect(screen.getByRole("img", { name: new RegExp(`平均有 ${Math.round(mm1(busy / 0.1, 0.1).L)} 个请求`) })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole("button", { name: "重来" }))
    await act(() => vi.advanceTimersByTimeAsync(1200))
    expect(screen.getByText("0.5 秒")).toBeTruthy()
  })

  it("leads to the first lesson, the reference page and every chapter", async () => {
    await open()
    const to = screen.getAllByRole("link").map((a) => a.getAttribute("href"))
    for (const path of ["/reference", "/glossary", ...course.curriculum.CHAPTERS.map((c) => `/learn/${c.id}`)]) expect(to).toContain(path)
  })
})
