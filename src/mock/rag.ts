import { CORPUS, CORPUS_META, getChunkById } from './corpus'
import { findPreset } from './presets'
import { plainOf } from './plain'
import { ensureEngine, searchChunks } from './retrievalClient'
import { PERSON_NAMES, clamp, noise, rewriteQuery } from './engine'
import type { ChatTurn, Chunk, RagParams, RagResult, RetrievedChunk, TraceStep } from '@/types'
import { queryRag } from '@/api/client'

/** Mock 多轮：从上文里捞最近出现的人名，消解「他/她/这人」等指代 */
function resolveWithHistory(query: string, history: ChatTurn[] | undefined, multiTurn: boolean): string {
  if (!multiTurn || !history?.length) return query
  if (!/(他|她|他们|她们|这人|此人|前者|后者)/.test(query)) return query
  const blob = [...history].reverse().map((t) => t.content).join('\n')
  const hit = PERSON_NAMES.find((name) => blob.includes(name))
  if (!hit) return query
  return query
    .replace(/他们|她们/g, hit)
    .replace(/他|她|这人|此人|前者|后者/g, hit)
}

/**
 * RAG 编排层（Mock 生成 + 真实检索）
 *
 * v2 升级：检索不再扫 20 个精选片段，而是经 Web Worker 跑全量 120 回索引
 * （2-gram 倒排 + 哈希伪向量混合 + 句子级重排），chunkSize/α/阈值/重排全部
 * 真实生效；答案 token 用 cl100k 真实分词计数（失败时降级为长度估算）。
 */

/** 词表：精选片段人工词表 ∪ 人物规范名（供 Query 改写扩展关键词） */
const KEYWORD_DICT: string[] = [...new Set([...CORPUS.flatMap((c) => c.keywords), ...PERSON_NAMES])]

let encodeFn: ((text: string) => number) | null = null

/** 真实 token 计数（cl100k_base，与后端通用口径一致；失败降级估算） */
async function countTokens(text: string): Promise<number> {
  try {
    if (!encodeFn) {
      const mod = await import('gpt-tokenizer')
      encodeFn = (s: string) => mod.encode(s).length
    }
    return encodeFn(text)
  } catch {
    return Math.round(text.length * 1.32)
  }
}

function toRetrieved(
  chunk: Chunk,
  vector: number,
  keyword: number,
  score: number,
  rr: number,
  rank: number,
  params: RagParams,
): RetrievedChunk {
  return {
    ...chunk,
    vectorScore: vector,
    keywordScore: keyword,
    score,
    rerankScore: rr,
    rank,
    passed: score >= params.threshold,
    cited: false,
  }
}

/** 把预置答案引用的片段对齐到检索结果顶部，保证角标、右栏、溯源抽屉三者一致 */
function alignCitations(
  chunks: RetrievedChunk[],
  ids: string[],
  params: RagParams,
): RetrievedChunk[] {
  const byId = new Map(chunks.map((c) => [c.id, c]))
  const desired = ids.map((id, i) => {
    const found = byId.get(id)
    const base = found ?? toRetrieved(getChunkById(id)!, 0.62, 0.58, 0.6, 0.6, 99, params)
    return { ...base, score: Math.max(base.score, 0.9 - i * 0.035), passed: true, cited: true }
  })
  const rest = chunks.filter((c) => !ids.includes(c.id)).map((c) => ({ ...c, cited: false }))
  return [...desired, ...rest]
    .slice(0, Math.max(params.topK, desired.length))
    .map((c, i) => ({ ...c, rank: i + 1 }))
}

function buildAnswer(
  rawQuery: string,
  picked: RetrievedChunk[],
  params: RagParams,
  totalChunks: number,
): string {
  if (picked.length === 0) {
    return (
      `我在已索引的 ${totalChunks.toLocaleString('zh-CN')} 个原文片段里，没找到足够贴合「${rawQuery}」的内容，相关度都没到 ${params.threshold.toFixed(2)}。\n\n` +
      '这次先不硬答，免得编出书里没有的东西。可以把「相关度阈值」调低一点、把 TopK 调大，或者换个更贴近原著的说法，比如「桃园结义」「煮酒论英雄」「三顾茅庐」。'
    )
  }

  const chapters = [...new Set(picked.map((c) => c.chapter))].slice(0, 3).join('、')
  const lines = picked
    .slice(0, 3)
    .map((c, i) => `${i + 1}）${plainOf(c)}[${i + 1}]（出自${c.chapter}《${c.chapterTitle}》）`)
    .join('\n\n')

  let answer =
    `关于「${rawQuery}」，我在《三国演义》里找到 ${picked.length} 处比较对得上的内容，主要在${chapters}。用现代白话说是：\n\n` +
    lines +
    `\n\n上面是白话讲法，原文片段放在右边，点角标能看出处。只说书里有的，没有额外编。`

  if (params.temperature >= 0.7) {
    answer += `\n\n【延伸解读】temperature=${params.temperature.toFixed(1)} 采用较开放的采样，可进一步联系人物性格线索加以推论；但此层属推断，不作为原文依据。`
  } else if (params.temperature <= 0.2) {
    answer += `\n\n（temperature=${params.temperature.toFixed(1)}，保守解码，仅复述原文可证部分。）`
  }
  return answer
}

/** 生成链路耗时：按 query 哈希稳定扰动，避免每次重渲染数字跳动 */
function traceMs(base: number, seed: string): number {
  return Math.round(base * (0.86 + noise(seed) * 0.3))
}

/** 后端模式开关：VITE_RAG_BACKEND=api 走 FastAPI+Milvus+硅基流动，默认走本地 mock */
const USE_BACKEND = import.meta.env.VITE_RAG_BACKEND === 'api'

export async function runRag(
  rawQuery: string,
  params: RagParams,
  history?: ChatTurn[],
): Promise<RagResult> {
  if (USE_BACKEND) {
    try {
      return await queryRag(rawQuery, params, history)
    } catch (err) {
      console.warn('[rag] 后端不可用，回退本地 mock：', err)
    }
  }
  const resolved = resolveWithHistory(rawQuery, history, params.multiTurn)
  const rw = rewriteQuery(resolved, KEYWORD_DICT)
  const seed = rw.text + params.hybridAlpha.toFixed(2)

  // 1) Worker 全量混合检索（α 混合 + 可选重排 + 阈值过滤都在引擎内完成）
  await ensureEngine(params.chunkSize).catch(() => {
    /* store 侧已初始化并处理失败；此处静默，searchChunks 会再抛出 */
  })
  const outcome = await searchChunks(rw, params)
  let candidates = outcome.candidates

  // 2) 达标片段 = 实际注入上下文的内容
  let picked = candidates.filter((c) => c.passed)

  // 3) 生成答案（预设问题用精写稿，其余走抽取式归纳）
  const preset = findPreset(rawQuery)
  let answer: string
  let citations: string[]
  let followups: string[]

  if (preset) {
    answer = preset.answer
    citations = preset.citations
    followups = preset.followups
    candidates = alignCitations(candidates, preset.citations, params)
    picked = candidates.filter((c) => c.passed)
  } else {
    picked = picked.slice(0, 3)
    answer = buildAnswer(rawQuery, picked, params, outcome.total)
    citations = picked.map((c) => c.id)
    followups = picked.length
      ? [
          `展开讲讲「${picked[0].chapter}」这一段`,
          `${picked[0].tags[0] ?? picked[0].chapter}在其他回目还有哪些记载？`,
          '把检索到的原文片段都列出来',
        ]
      : ['桃园结义立了什么誓？', '曹操为什么被称为奸雄？', '诸葛亮为什么要北伐？']
    candidates = candidates.map((c) => ({ ...c, cited: citations.includes(c.id) }))
  }

  const passedCount = candidates.filter((c) => c.passed).length
  const contextTokens = picked.reduce((sum, c) => sum + c.tokens, 0) + 64
  const histN = params.multiTurn && history?.length ? history.length : 0
  const rewriteDetail = [
    resolved !== rawQuery ? `多轮消解：${rawQuery} → ${resolved}` : null,
    `实体归一 · 扩展 ${rw.keywords.length} 个关键词 · ${rw.concepts.length} 个概念`,
    histN ? `上文 ${histN} 条` : params.multiTurn ? '多轮开但无上文' : '多轮关',
  ].filter(Boolean).join(' · ')
  const steps: TraceStep[] = [
    {
      key: 'rewrite',
      label: 'Query 改写',
      detail: rewriteDetail,
      ms: traceMs(18, seed + 'rw'),
    },
    {
      key: 'embed',
      label: '向量化',
      detail: `query → ${CORPUS_META.dimensions} 维（1024 维哈希向量，可接真实 embedding）`,
      ms: traceMs(34, seed + 'em'),
    },
    {
      key: 'retrieve',
      label: '混合检索',
      detail: `α=${params.hybridAlpha.toFixed(2)} 语义 / ${(1 - params.hybridAlpha).toFixed(2)} 关键词 · 全库 ${outcome.total.toLocaleString('zh-CN')} 块 · 候选 ${candidates.length} · 达标 ${passedCount}`,
      ms: Math.max(Math.round(outcome.ms), 1),
    },
    {
      key: 'rerank',
      label: params.rerank ? '重排序' : '重排序（已跳过）',
      detail: params.rerank
        ? '句子级覆盖度 cross-encoder 模拟 · 命中句即引用高亮'
        : '按混合检索原始得分排序',
      ms: params.rerank ? traceMs(42, seed + 'rr') : 0,
    },
    {
      key: 'context',
      label: '上下文组装',
      detail: `${picked.length} 片段 · ${contextTokens.toLocaleString('zh-CN')} tokens / 8k 窗口（cl100k 真实计数）`,
      ms: traceMs(22, seed + 'cx'),
    },
    {
      key: 'generate',
      label: '答案生成',
      detail: `${params.model} · temperature=${params.temperature.toFixed(1)} · 流式输出${histN ? ` · 带上文 ${histN} 条` : ''}`,
      ms: traceMs(560, seed + 'gen'),
    },
  ]

  const confidenceBase = picked.length
    ? picked.reduce((sum, c) => sum + (params.rerank ? c.rerankScore : c.score), 0) / picked.length
    : 0

  return {
    rewrittenQuery: rw.text,
    keywords: rw.keywords,
    chunks: candidates,
    trace: steps,
    answer,
    citations,
    followups,
    metrics: {
      latency: steps.reduce((sum, s) => sum + s.ms, 0),
      tokens: await countTokens(answer),
      confidence: clamp(confidenceBase * (1 - params.temperature * 0.08), 0, 1),
      contextTokens,
    },
  }
}

/** 把答案切成小块，供流式打字机逐帧追加 */
export function chunkAnswer(text: string, size = 3): string[] {
  const pieces: string[] = []
  for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size))
  return pieces
}
