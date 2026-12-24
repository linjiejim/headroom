import * as React from "react"
import { HomePage as CourseHome } from "jim-learn/kit"

const Opening = React.lazy(() => import("./Opening"))

/** The series' home page with this course's words and its opening: how a server that is nearly busy falls apart. */
export function HomePage() {
  return (
    <CourseHome
      title={
        <>
          <span className="inline-block">只忙了一点，</span>
          <span className="inline-block">为什么慢了一倍？</span>
        </>
      }
      lead="一台服务器前排着队。点一下，让它再忙一点。"
      demo={<Opening />}
      demoHeight={480}
      point={{
        title: "平时要留出来的那一截，就叫 headroom",
        text: "系统为什么会突然变慢、突然垮掉，该在哪留余量，留多少。每节课一个能拖的小模型，数字都是真算的。",
      }}
      links={[{ to: "/reference", label: "速查" }]}
    />
  )
}
