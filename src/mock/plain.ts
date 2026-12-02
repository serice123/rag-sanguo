import curatedData from './curated.json'
import type { RetrievedChunk } from '@/types'

/**
 * 白话输出层：索引与溯源仍用原文，答案正文优先取精选片段的现代白话释义。
 * 全量索引中的动态分块没有人工白话，按回目/关键词映射回精选片段的 plain；
 * 实在没有映射时，用原文句子做轻量口语化改写，保证输出是中文白话而非书面文言。
 */

type Featured = {
  id: string
  chapter: string
  chapterTitle: string
  highlight: string
  plain?: string
  tags?: string[]
  keywords?: string[]
  concepts?: string[]
}

const FEATURED: Featured[] = (curatedData as { chunks: Featured[] }).chunks
const PLAIN_BY_CHAPTER = new Map<string, string>()
const PLAIN_BY_KEYWORD = new Map<string, string>()

for (const f of FEATURED) {
  if (!f.plain) continue
  PLAIN_BY_CHAPTER.set(f.chapter, PLAIN_BY_CHAPTER.get(f.chapter) ?? f.plain)
  for (const k of [...(f.keywords ?? []), ...(f.tags ?? []), f.highlight]) {
    if (k) PLAIN_BY_KEYWORD.set(k, f.plain)
  }
}

/** 把文言/书面语常见词换成口语说法，没有命中映射时兜底 */
function toColloquial(text: string): string {
  const replaces: [RegExp, string][] = [
    [/曰/g, '说'], [/云/g, '说'], [/汝/g, '你'], [/吾/g, '我'],
    [/甚/g, '很'], [/皆/g, '都'], [/乃/g, '是'], [/亦/g, '也'],
    [/遂/g, '于是'], [/即/g, '就'], [/未几/g, '不久'], [/须臾/g, '一会儿'],
    [/道:/g, '说道：'], [/问道/g, '问'], [/答道/g, '答'],
    [/大喜/g, '非常高兴'], [/大怒/g, '非常生气'], [/迟疑/g, '犹豫'],
  ]
  let out = text.replace(/\s+/g, '')
  for (const [re, to] of replaces) out = out.replace(re, to)
  return out.slice(0, 90)
}

/** 为一个命中分块取现代白话说明 */
export function plainOf(chunk: RetrievedChunk): string {
  const direct = (chunk as RetrievedChunk & { plain?: string }).plain
  if (direct) return direct
  for (const k of [...chunk.keywords, ...chunk.tags, chunk.highlight]) {
    const hit = PLAIN_BY_KEYWORD.get(k)
    if (hit) return hit
  }
  const byChapter = PLAIN_BY_CHAPTER.get(chunk.chapter)
  if (byChapter) return byChapter
  return toColloquial(chunk.text)
}
