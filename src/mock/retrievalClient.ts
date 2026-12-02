import type { RagParams, RetrievedChunk } from '@/types'
import type { ProgressReport, RewrittenQuery } from './engine'
import { getIndexStatus, rebuildIndex as apiRebuildIndex } from '@/api/client'

/**
 * 检索客户端：mock 模式把 Worker 包成 Promise API；api 模式改走后端 /api。
 * 浏览器无 Worker 的环境（如 Node 冒烟测试）会直接抛错，由调用方降级。
 */

export interface EngineStats {
  chunkCount: number
  chunkSize: number
  chars: number
  ms: number
}

export interface SearchOutcome {
  candidates: RetrievedChunk[]
  ms: number
  scanned: number
  total: number
}

type ProgressCb = (p: ProgressReport) => void

const USE_BACKEND = import.meta.env.VITE_RAG_BACKEND === 'api'

let worker: Worker | null = null
let stats: EngineStats | null = null
let readyPromise: Promise<EngineStats> | null = null
let readyResolve: ((s: EngineStats) => void) | null = null
let readyReject: ((e: Error) => void) | null = null
let progressCb: ProgressCb | null = null
let reqSeq = 0
const pending = new Map<number, { resolve: (o: SearchOutcome) => void; reject: (e: Error) => void }>()

function ensureWorker(): Worker {
  if (worker) return worker
  if (typeof Worker === 'undefined') {
    throw new Error('当前环境不支持 Web Worker')
  }
  worker = new Worker(new URL('../workers/retrieval.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as Record<string, unknown>
    switch (m.type) {
      case 'progress':
        progressCb?.(m as unknown as ProgressReport)
        break
      case 'ready':
        stats = m.stats as EngineStats
        readyResolve?.(stats)
        break
      case 'searchResult': {
        const reqId = m.reqId as number
        const p = pending.get(reqId)
        pending.delete(reqId)
        p?.resolve({
          candidates: m.candidates as RetrievedChunk[],
          ms: m.ms as number,
          scanned: m.scanned as number,
          total: m.total as number,
        })
        break
      }
      case 'fatal': {
        const err = new Error(String(m.message))
        const reqId = m.reqId as number | undefined
        if (reqId !== undefined) {
          const p = pending.get(reqId)
          pending.delete(reqId)
          p?.reject(err)
        } else {
          readyReject?.(err)
        }
        break
      }
      default:
        break
    }
  }
  worker.onerror = (ev: ErrorEvent) => {
    const err = new Error(ev.message || '检索 Worker 异常')
    readyReject?.(err)
    for (const p of pending.values()) p.reject(err)
    pending.clear()
    worker?.terminate()
    worker = null
    readyPromise = null
  }
  return worker
}

/** 启动/获取引擎（幂等）。onProgress 在建索引期间持续回调。 */
export function ensureEngine(chunkSize: number, onProgress?: ProgressCb): Promise<EngineStats> {
  if (USE_BACKEND) {
    if (readyPromise) return readyPromise as Promise<EngineStats>
    progressCb = onProgress ?? null
    readyPromise = getIndexStatus()
      .then((r) => {
        const s: EngineStats = {
          chunkCount: r.vectorCount,
          chunkSize: chunkSize,
          chars: r.vectorCount * chunkSize,
          ms: 0,
        }
        stats = s
        progressCb?.({ phase: 'embed', value: 1, detail: '后端索引已就绪' })
        return s
      })
      .catch((err) => {
        readyPromise = null
        throw err
      })
    return readyPromise as Promise<EngineStats>
  }
  if (readyPromise) return readyPromise
  progressCb = onProgress ?? null
  readyPromise = new Promise<EngineStats>((resolve, reject) => {
    readyResolve = resolve
    readyReject = reject
    try {
      ensureWorker().postMessage({ type: 'init', chunkSize })
    } catch (err) {
      readyPromise = null
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
  return readyPromise
}

/** 等待引擎就绪（不主动初始化） */
export function engineReady(): boolean {
  return stats !== null
}

/** 当前引擎统计（未就绪时为 null，用于 UI 展示真实分块数） */
export function getEngineStats(): EngineStats | null {
  return stats
}

/** 重建索引：chunkSize 真实生效，复用同一 Worker / 后端 */
export function reindex(chunkSize: number, onProgress?: ProgressCb): Promise<EngineStats> {
  if (USE_BACKEND) {
    progressCb = onProgress ?? null
    progressCb?.({ phase: 'chunk', value: 0.1, detail: '后端开始重建索引' })
    return apiRebuildIndex(chunkSize)
      .then(() => getIndexStatus())
      .then((r) => {
        const s: EngineStats = {
          chunkCount: r.vectorCount,
          chunkSize,
          chars: r.vectorCount * chunkSize,
          ms: 0,
        }
        stats = s
        readyPromise = Promise.resolve(s)
        progressCb?.({ phase: 'embed', value: 1, detail: '后端索引重建完成' })
        return s
      })
  }
  const w = ensureWorker()
  progressCb = onProgress ?? null
  const p = new Promise<EngineStats>((resolve, reject) => {
    readyResolve = resolve
    readyReject = reject
    w.postMessage({ type: 'rebuild', chunkSize })
  })
  readyPromise = p
  return p
}

/** 全量混合检索（query 已由 rag.ts 改写） */
export function searchChunks(rq: RewrittenQuery, params: RagParams): Promise<SearchOutcome> {
  // api 模式下实际检索由 runRag→queryRag 直接完成，此函数不会被调用；
  // 保留 Worker 实现供 mock 模式与 Node 冒烟测试使用。
  const w = ensureWorker()
  const reqId = ++reqSeq
  return new Promise<SearchOutcome>((resolve, reject) => {
    pending.set(reqId, { resolve, reject })
    w.postMessage({ type: 'search', reqId, query: rq, params })
  })
}
