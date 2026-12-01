import * as React from "react"
import { BookA, TableProperties } from "lucide-react"
import { HomePage as CourseHome } from "jim-learn/kit"

// The demo widget brings the lab toolkit and KaTeX with it; keep them out of the first download.
const UtilizationLab = React.lazy(() => import("@/widgets/queueing/UtilizationLab").then((m) => ({ default: m.UtilizationLab })))

const SHORTCUTS = [
  { to: "/reference", icon: TableProperties, title: "速查", text: "延迟数量级、几个 9 对应的停机时间、估算常用数和公式，估算时摆在手边。" },
  { to: "/glossary", icon: BookA, title: "术语表", text: "遇到没见过的词和缩写，来这里查一句话解释。" },
]

/** The kit's home page with this course's pitch, its demo (the utilization lab the name comes from) and its reference pages. */
export function HomePage() {
  return (
    <CourseHome
      title="拖一拖，看懂系统为什么会慢、会挂"
      lead="一节课、一个小模型、一条规律。排队、缓存、重试、复制、分片：仿真算出来的数字旁边列着公式给的理论值，讲清为什么要它、什么时候需要、代价是什么。"
      demo={<UtilizationLab compact />}
      shortcuts={SHORTCUTS}
    />
  )
}
