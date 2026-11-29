import * as React from "react"
import { Check, Telescope } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { SliderField, formatValue } from "./Lab"

/*
 * Predict before you look. Where a result is worth guessing, the lesson asks for a guess first and then
 * reveals the answer, so the number lands against an expectation instead of sliding past.
 * Unlike <Quiz>, there is no wrong-try-again: one guess, then the answer and why, whatever was picked.
 */

function Frame({ question, children }: { question: React.ReactNode; children: React.ReactNode }) {
  return (
    <div data-predict className="not-prose my-6 rounded-lg border text-body">
      <div className="flex items-start gap-2 px-4 pt-3">
        <Telescope aria-hidden className="mt-0.5 size-4 shrink-0 text-faint-foreground" />
        <p className="min-w-0 flex-1">
          <span className="text-small font-medium text-muted-foreground">先猜一猜　</span>
          <span className="font-medium">{question}</span>
        </p>
      </div>
      {children}
    </div>
  )
}

/** A number to guess on a slider, then compare with the real one. */
export function Guess({
  question,
  min,
  max,
  step,
  log,
  unit,
  format,
  initial,
  answer,
  explain,
}: {
  question: React.ReactNode
  min: number
  max: number
  step?: number
  log?: boolean
  unit?: string
  format?: (v: number) => string
  /** Where the slider starts. Default: the low end. */
  initial?: number
  answer: number
  /** Why it is that number. Shown after revealing. */
  explain?: React.ReactNode
}) {
  const [value, setValue] = React.useState(initial ?? min)
  const [shown, setShown] = React.useState(false)
  const show = format ?? ((v: number) => formatValue(v, unit))
  const ratio = answer > 0 && value > 0 ? Math.max(value / answer, answer / value) : Infinity
  const verdict = ratio <= 1.15 ? "几乎猜中了。" : ratio <= 1.6 ? "差得不远。" : value < answer ? "实际比你猜的大得多。" : "实际比你猜的小得多。"
  return (
    <Frame question={question}>
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <SliderField label="我猜" value={value} onChange={setValue} min={min} max={max} step={step} log={log} format={show} disabled={shown} />
        </div>
        {!shown && (
          <Button variant="secondary" className="shrink-0" onClick={() => setShown(true)}>
            揭晓答案
          </Button>
        )}
      </div>
      {shown && (
        <div aria-live="polite" className="flex flex-col gap-1 border-t px-4 py-3 text-small">
          <p>
            <span className="font-medium">
              你猜 <span className="tabular">{show(value)}</span>，答案是 <span className="tabular">{show(answer)}</span>。
            </span>
            <span className="text-muted-foreground">{verdict}</span>
          </p>
          {explain && <p className="text-muted-foreground">{explain}</p>}
          <button
            type="button"
            className="self-start text-small text-muted-foreground underline decoration-input underline-offset-4 transition-colors duration-(--duration-fast) hover:text-foreground hover:decoration-foreground"
            onClick={() => setShown(false)}
          >
            重新猜
          </button>
        </div>
      )}
    </Frame>
  )
}

/** A choice to predict: pick one, then see which it is and why. */
export function Predict({ question, options, answer, explain }: { question: React.ReactNode; options: React.ReactNode[]; answer: number; explain?: React.ReactNode }) {
  const [picked, setPicked] = React.useState<number | null>(null)
  return (
    <Frame question={question}>
      <div role="radiogroup" aria-label="选项" className="flex flex-col gap-1.5 px-4 py-3">
        {options.map((opt, i) => {
          const isAnswer = picked != null && i === answer
          return (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={picked === i}
              disabled={picked != null}
              onClick={() => setPicked(i)}
              className={cn(
                "flex min-h-(--control-lg) items-center gap-2.5 rounded-md border px-3 py-1.5 text-left",
                "transition-colors duration-(--duration-fast) enabled:hover:bg-accent disabled:cursor-default",
                isAnswer && "border-success bg-success-subtle",
                picked === i && !isAnswer && "border-input bg-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full border border-input text-caption font-medium text-muted-foreground [&_svg]:size-3.5",
                  isAnswer && "border-success bg-success text-background",
                )}
              >
                {isAnswer ? <Check /> : String.fromCharCode(65 + i)}
              </span>
              <span className="min-w-0 flex-1">{opt}</span>
              {picked === i && <span className="shrink-0 text-caption text-muted-foreground">你的猜测</span>}
            </button>
          )
        })}
      </div>
      {picked != null && (
        <div aria-live="polite" className="border-t px-4 py-3 text-small">
          <span className="font-medium">{picked === answer ? "猜对了。" : `答案是 ${String.fromCharCode(65 + answer)}。`}</span>
          {explain && <span className="text-muted-foreground"> {explain}</span>}
        </div>
      )}
    </Frame>
  )
}
