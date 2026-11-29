import type * as React from "react"

/*
 * The course's signature readout: what the simulation measured beside what the formula predicts.
 * Put it in <LabReadouts> next to plain <Readout>s. The two numbers are labelled in words, so it never
 * relies on colour; the theory value is the lighter one.
 */
export function VsReadout({ label, sim, theory, color, note }: { label: React.ReactNode; sim: React.ReactNode; theory: React.ReactNode; color?: string; note?: React.ReactNode }) {
  return (
    <div className="min-w-32">
      <dt className="flex items-center gap-1.5 text-caption text-faint-foreground">
        {color && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />}
        {label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-3">
        <span className="whitespace-nowrap">
          <span className="text-caption text-muted-foreground">仿真 </span>
          <span className="tabular text-heading font-semibold">{sim}</span>
        </span>
        <span className="whitespace-nowrap">
          <span className="text-caption text-muted-foreground">理论 </span>
          <span className="tabular text-heading text-muted-foreground">{theory}</span>
        </span>
      </dd>
      {note && <dd className="text-caption text-muted-foreground">{note}</dd>}
    </div>
  )
}
