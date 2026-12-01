import type { Locale, TextOverrides } from "jim-learn/kit/config"

/*
 * Where this course's words differ from the kit's (jim-learn/kit text.ts): search, the glossary's example, and the
 * page descriptions the build writes. Only Chinese for now; English falls back to the kit's own words.
 * The build reads it in Node too (src/site/seo.ts), so it imports nothing but types.
 */
export const TEXT: Partial<Record<Locale, TextOverrides>> = {
  zh: {
    search: { placeholder: "搜索课程、速查和术语" },
    glossary: { placeholder: "例如：利用率、p99、SLO" },
    seo: {
      chapterDescription: (summary, n) => `${summary}共 ${n} 节课，每节配一个能拖能调、数值真算的小模型。`,
      lessonDescription: (summary, chapter, level, minutes) => `${summary}「${chapter}」一章，${level}，约 ${minutes} 分钟，边拖边看的交互模型。`,
    },
  },
}
