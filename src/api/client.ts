/** 后端 RAG API 客户端：原生 fetch + 字段适配，保证 UI 组件零改动 */
import type { ChatTurn, RagParams, RagResult, RetrievedChunk, TraceStep, TraceKey, MessageMetrics } from '@/types'

function queryBody(query: string, params: RagParams, history?: ChatTurn[]) {
  return JSON.stringify({
    query,
    ...params,
    history: params.multiTurn && history?.length ? history : [],
  })
}

const VALID_KEYS: TraceKey[] = ['rewrite', 'embed', 'retrieve', 'rerank', 'context', 'generate']

async function request<T>(path: string, init?: RequestInit, timeoutMs = 240000): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const resp = await fetch(`/api${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    })
    if (!resp.ok) {
      const text = await resp.text().catch(() => '')
      throw new Error(`API ${resp.status}: ${text.slice(0, 200)}`)
    }
    return (await resp.json()) as T
  } finally { clearTimeout(timer) }
}

function adaptChunk(c: Record<string, unknown>, i: number): RetrievedChunk {
  const score = Number(c.score ?? 0)
  return {
    id: String(c.id ?? `c${i + 1}`),
    chapter: String(c.chapter ?? ''),
    chapterTitle: String(c.chapterTitle ?? ''),
    volume: String(c.volume ?? ''),
    text: String(c.text ?? ''),
    highlight: String(c.highlight ?? ''),
    tags: Array.isArray(c.tags) ? c.tags.map(String) : [],
    keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [],
    concepts: Array.isArray(c.concepts) ? c.concepts.map(String) : [],
    offset: Number(c.offset ?? 0),
    tokens: Number(c.tokens ?? Math.round(String(c.text ?? '').length * 1.32)),
    vectorScore: Number(c.vectorScore ?? score),
    keywordScore: Number(c.keywordScore ?? score),
    score,
    rerankScore: Number(c.rerankScore ?? score),
    rank: Number(c.rank ?? i + 1),
    passed: c.passed !== undefined ? Boolean(c.passed) : true,
    cited: Boolean(c.cited),
    parentText: c.parentText ? String(c.parentText) : undefined,
  }
}

function adaptTrace(steps: Record<string, unknown>[]): TraceStep[] {
  return (steps || []).map((s) => ({
    key: (VALID_KEYS.includes(s.key as TraceKey) ? s.key : 'generate') as TraceKey,
    label: String(s.label ?? ''),
    detail: String(s.detail ?? ''),
    ms: Number(s.ms ?? 0),
  }))
}

function adaptResult(d: Record<string, unknown>): RagResult {
  const rawMetrics = (d.metrics || {}) as Record<string, unknown>
  const chunks = ((d.chunks || []) as Record<string, unknown>[]).map(adaptChunk)
  const metrics: MessageMetrics = {
    latency: Number(rawMetrics.latency ?? 0),
    tokens: Number(rawMetrics.tokens ?? String(d.answer ?? '').length),
    confidence: Number(rawMetrics.confidence ?? 0),
    contextTokens: Number(rawMetrics.contextTokens ?? 0),
  }
  return {
    rewrittenQuery: String(d.rewrittenQuery ?? ''),
    keywords: Array.isArray(d.keywords) ? d.keywords.map(String) : [],
    chunks,
    trace: adaptTrace((d.trace || []) as Record<string, unknown>[]),
    answer: String(d.answer ?? ''),
    citations: Array.isArray(d.citations) ? d.citations.map(String) : [],
    followups: Array.isArray(d.followups) ? d.followups.map(String) : [],
    metrics,
  }
}

export function queryRag(query: string, params: RagParams, history?: ChatTurn[]): Promise<RagResult> {
  return request<Record<string, unknown>>('/query', {
    method: 'POST',
    body: queryBody(query, params, history),
  }).then(adaptResult)
}

/** 只检索、不生成，供参数面板试算，避免打开页面就打一次大模型 */
export function retrieveRag(query: string, params: RagParams): Promise<RagResult> {
  // 试算不带会话历史，避免为预览多打一次改写 LLM
  return request<Record<string, unknown>>('/retrieve', {
    method: 'POST',
    body: queryBody(query, { ...params, multiTurn: false }),
  }).then((data) => adaptResult({ ...data, answer: '', followups: data.followups ?? [] }))
}

export interface HealthOut {
  status: string; milvusConnected: boolean; ollamaConfigured: boolean; provider?: string;
  version: string; model: string; embeddingModel: string; dim: number
}
export function getHealth(): Promise<HealthOut> {
  return request<HealthOut>('/health')
}

export interface IndexStatus {
  collection: string; vectorCount: number; dim: number;
  embeddingModel: string; llmModel: string; chapters: number; chunkSize: number
}
export function getIndexStatus(): Promise<IndexStatus> {
  return request<IndexStatus>('/stats')
}

export function rebuildIndex(chunkSize?: number): Promise<{ status: string; written: number; collection: string }> {
  return request('/ingest', { method: 'POST', body: JSON.stringify({ limit: null, chunkSize }) })
}

export interface StreamEvents {
  onMeta: (meta: { rewrittenQuery: string; keywords: string[]; chunks: RagResult['chunks']; trace: RagResult['trace']; citations: string[] }) => void
  onDelta: (text: string) => void
  onDone: (metrics: RagResult['metrics'], followups?: string[]) => void
  onError: (message: string) => void
}

/** 真流式问答：POST /api/query/stream，SSE 逐 token 回调，返回 abort 函数 */
export function streamRag(query: string, params: RagParams, ev: StreamEvents, history?: ChatTurn[]): () => void {
  const ctrl = new AbortController()
  void (async () => {
    try {
      const resp = await fetch('/api/query/stream', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: queryBody(query, params, history),
      })
      if (!resp.ok) {
        const detail = await resp.text().catch(() => '')
        ev.onError(`API ${resp.status}${detail ? `：${detail.slice(0, 240)}` : ''}`)
        return
      }
      const reader = resp.body?.getReader()
      if (!reader) { ev.onError('无响应流'); return }
      const dec = new TextDecoder()
      let buf = ''
      let terminalEvent = false
      while (true) {
        const { value, done } = await reader.read()
        if (done) {
          buf += dec.decode()
          break
        }
        buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n')
        let idx: number
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const raw = buf.slice(0, idx); buf = buf.slice(idx + 2)
          const line = raw.split('\n').find((l) => l.startsWith('data: '))
          if (!line) continue
          let msg: Record<string, unknown>
          try { msg = JSON.parse(line.slice(6)) } catch { continue }
          if (msg.type === 'meta') {
            const rawChunks = (msg.chunks as Record<string, unknown>[]) ?? []
            ev.onMeta({ rewrittenQuery: String(msg.rewrittenQuery ?? ''), keywords: (msg.keywords as string[]) ?? [], chunks: rawChunks.map(adaptChunk), trace: (msg.trace as RagResult['trace']) ?? [], citations: (msg.citations as string[]) ?? [] })
          } else if (msg.type === 'delta') {
            ev.onDelta(String(msg.text ?? ''))
          } else if (msg.type === 'done') {
            terminalEvent = true
            ev.onDone(
              (msg.metrics as RagResult['metrics']) ?? { latency: 0, tokens: 0, confidence: 0, contextTokens: 0 },
              Array.isArray(msg.followups) ? (msg.followups as unknown[]).map(String) : [],
            )
          } else if (msg.type === 'error') {
            terminalEvent = true
            ev.onError(String(msg.message ?? '流式生成失败'))
          }
        }
      }
      if (!terminalEvent && !ctrl.signal.aborted) ev.onError('服务端提前结束了响应，请检查后端日志或重新提问')
    } catch (err) {
      if (!ctrl.signal.aborted) ev.onError(err instanceof Error ? err.message : String(err))
    }
  })()
  return () => ctrl.abort()
}

export const API_AVAILABLE = true
