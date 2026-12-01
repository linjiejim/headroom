import * as React from "react"
import { Link } from "react-router"
import { Lab, LabNote, LabReadouts, LabStage, Readout, trace } from "@/lab"
import { CLAIMS, type Check } from "./review"

/*
 * Review an assistant's design claim by claim: say whether each one holds up, then see the check, computed
 * with the course's models (a simulation beside the theory where the course has one).
 */

export function ReviewLab() {
  const [verdicts, setVerdicts] = React.useState<(boolean | undefined)[]>([])
  const checks = React.useRef(new Map<number, Check>())
  const checkOf = (i: number) => {
    let c = checks.current.get(i)
    if (!c) checks.current.set(i, (c = CLAIMS[i].check()))
    return c
  }
  const answered = verdicts.filter((v) => v != null).length
  const right = verdicts.filter((v, i) => v != null && v === CLAIMS[i].holds).length
  const holding = CLAIMS.filter((c) => c.holds).length
  const done = answered === CLAIMS.length

  return (
    <Lab
      title="逐条核对：演唱会抢票系统"
      hint="一份 AI 给的方案：日活 200 万，开票时三成的人在两分钟里涌进来。每一条先判断站不站得住，再看用这门课的模型算出来的结果。"
      onReset={() => setVerdicts([])}
    >
      <LabStage plain>
        <ol className="divide-y">
          {CLAIMS.map((c, i) => {
            const v = verdicts[i]
            const check = v != null ? checkOf(i) : null
            const ok = v === c.holds
            return (
              <li key={i} className="px-4 py-3 text-small">
                <div className="flex gap-2">
                  <span className="tabular text-muted-foreground">{i + 1}.</span>
                  <span className="min-w-0 flex-1">{c.text}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 pl-5" role="group" aria-label={`第 ${i + 1} 条`}>
                  {[true, false].map((holds) => (
                    <button
                      key={String(holds)}
                      type="button"
                      aria-pressed={v === holds}
                      onClick={() => setVerdicts((p) => Object.assign([...p], { [i]: holds }))}
                      className={[
                        "rounded-md border px-2.5 py-1 transition-colors",
                        v === holds ? (ok ? "border-success bg-success-subtle" : "border-destructive bg-destructive-subtle") : "hover:bg-accent",
                      ].join(" ")}
                    >
                      {holds ? "站得住" : "站不住"}
                    </button>
                  ))}
                </div>
                {check && (
                  <div className="mt-2 pl-5 text-muted-foreground" aria-live="polite">
                    <span className={ok ? "font-medium text-success" : "font-medium text-destructive"}>{ok ? "判断对了。" : "再想想。"}</span>
                    <span className="text-foreground">{c.holds ? "这条站得住。" : "这条站不住。"}</span>
                    {check.line}
                    {check.sim != null && (
                      <span className="tabular">
                        {" "}
                        （仿真 <span className="text-foreground">{check.sim}</span>，理论 {check.theory}）
                      </span>
                    )}{" "}
                    <Link to={c.lesson.href} className="underline underline-offset-2">
                      {c.lesson.title}
                    </Link>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </LabStage>
      <LabReadouts>
        <Readout label="已判断" value={`${answered} / ${CLAIMS.length}`} />
        <Readout label="判断对了" value={`${right} 条`} color={trace.good} />
        <Readout label="方案里站得住的" value={done ? `${holding} / ${CLAIMS.length}` : "全部判断完再看"} />
      </LabReadouts>
      <LabNote tone={done ? (right >= CLAIMS.length - 1 ? "good" : "warn") : "neutral"}>
        {done
          ? `九条里站得住的只有 ${holding} 条。错的那些不是算错了，而是漏了：漏了峰值、漏了写、漏了相关故障、漏了光速。审方案时，每一条都问一句「数字从哪来，代价写了没有」。`
          : "每一条都像是对的：用词专业，数字具体。逐条用前面的模型算一遍。"}
      </LabNote>
    </Lab>
  )
}
