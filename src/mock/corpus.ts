import curatedData from './curated.json'
import type { Chunk } from '@/types'

/**
 * 精选片段与知识库元信息（Mock 层小数据源，~4KB）
 * - CORPUS：20 个经典片段，供预设答案的引用对齐与溯源兜底（tokens 为估算值；
 *   全量索引内的同名片段 tokens 为 cl100k 真实计数，以 public/full-corpus.json 为准）
 * - 全量 120 回分块在 Web Worker 中按 chunkSize 动态构建，见 src/mock/engine.ts
 */

export const CORPUS: Chunk[] = curatedData.chunks as Chunk[]

export const CORPUS_META = {
  book: '三国演义',
  author: '罗贯中',
  totalChars: 608315,
  chapters: 120,
  embeddingModel: 'bge-m3',
  dimensions: 1024,
  tokenizer: 'cl100k_base',
}

/**
 * 1~120 的中文回目，与《三国演义》原文标题一致，供标量过滤。
 * 一百以上不补「零」、一百一十不写成「一百一十」：第一百一回、第一百十回、第一百十一回。
 */
function cnNumber(n: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  if (n < 10) return digits[n]
  if (n < 20) return '十' + (n % 10 ? digits[n % 10] : '')
  if (n < 100) return digits[Math.floor(n / 10)] + '十' + (n % 10 ? digits[n % 10] : '')
  const rest = n % 100
  const hundred = digits[Math.floor(n / 100)] + '百'
  if (rest === 0) return hundred
  if (rest < 10) return hundred + digits[rest]
  if (rest < 20) return hundred + '十' + (rest % 10 ? digits[rest % 10] : '')
  return hundred + digits[Math.floor(rest / 10)] + '十' + (rest % 10 ? digits[rest % 10] : '')
}

export const CHAPTERS: string[] = Array.from(
  { length: CORPUS_META.chapters },
  (_, i) => `第${cnNumber(i + 1)}回`,
)

const CHUNK_MAP = new Map(CORPUS.map((c) => [c.id, c]))

export function getChunkById(id: string): Chunk | undefined {
  return CHUNK_MAP.get(id)
}

/** 引擎就绪前的分块数估算（就绪后由真实引擎统计取代） */
export function estimateChunkCount(chunkSize: number): number {
  return Math.round(CORPUS_META.totalChars / chunkSize)
}
