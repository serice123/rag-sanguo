import {
  buildIndex,
  search,
  type EngineIndex,
  type FullCorpusData,
  type ProgressReport,
  type RewrittenQuery,
} from '../mock/engine'
import type { RagParams, RetrievedChunk } from '../types'

/**
 * 检索 Worker：持有全量索引，主线程通过 postMessage 通信。
 * 协议：
 *  → { type:'init'|'rebuild', chunkSize }          建索引（progress/ready 回报）
 *  → { type:'search', reqId, query, params }       检索（searchResult 回报）
 *  ← { type:'progress', phase, value, detail }
 *  ← { type:'ready', stats }
 *  ← { type:'searchResult', reqId, candidates, ms, scanned, total }
 *  ← { type:'fatal', message }
 */

interface SearchOutcomeMsg {
  candidates: RetrievedChunk[]
  ms: number
  scanned: number
  total: number
}

type InMsg =
  | { type: 'init' | 'rebuild'; chunkSize: number }
  | { type: 'search'; reqId: number; query: RewrittenQuery; params: RagParams }

const ctx = self as unknown as {
  postMessage: (m: unknown) => void
  onmessage: ((e: MessageEvent<InMsg>) => void) | null
}

let corpus: FullCorpusData | null = null
let index: EngineIndex | null = null

async function loadCorpus(): Promise<FullCorpusData> {
  if (corpus) return corpus
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  const res = await fetch(`${base}full-corpus.json`)
  if (!res.ok) throw new Error(`语料加载失败：HTTP ${res.status}`)
  corpus = (await res.json()) as FullCorpusData
  return corpus
}

function build(chunkSize: number): void {
  void loadCorpus()
    .then((data) => {
      const t0 = performance.now()
      index = buildIndex(data, chunkSize, (p: ProgressReport) => {
        ctx.postMessage({ type: 'progress', ...p })
      })
      ctx.postMessage({
        type: 'ready',
        stats: {
          chunkCount: index.N,
          chunkSize,
          chars: index.chars,
          ms: Math.round(performance.now() - t0),
        },
      })
    })
    .catch((err: unknown) => {
      ctx.postMessage({ type: 'fatal', message: String(err instanceof Error ? err.message : err) })
    })
}

ctx.onmessage = (e: MessageEvent<InMsg>) => {
  const msg = e.data
  if (msg.type === 'init' || msg.type === 'rebuild') {
    build(msg.chunkSize)
    return
  }
  if (msg.type === 'search') {
    try {
      if (!index) throw new Error('索引尚未就绪')
      const out: SearchOutcomeMsg = { ...search(index, msg.query, msg.params) }
      ctx.postMessage({ type: 'searchResult', reqId: msg.reqId, ...out })
    } catch (err: unknown) {
      ctx.postMessage({
        type: 'fatal',
        reqId: msg.reqId,
        message: String(err instanceof Error ? err.message : err),
      })
    }
  }
}
