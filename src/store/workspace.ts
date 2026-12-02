import { computed, reactive, watch } from 'vue'
import { DYNAMIC_WALLPAPERS } from '@/data/dynamicWallpapers'
import { runRag, chunkAnswer } from '@/mock/rag'
import { estimateChunkCount, getChunkById } from '@/mock/corpus'
import { ensureEngine, reindex } from '@/mock/retrievalClient'
import { rebuildIndex as apiRebuildIndex, getIndexStatus, streamRag } from '@/api/client'
import type { ProgressReport } from '@/mock/engine'
import type {
  ChatTurn,
  Chunk,
  Message,
  RagParams,
  Session,
  Theme,
  ToastItem,
  TraceStep,
  RetrievedChunk,
} from '@/types'

/**
 * 全局单例 store（不引入 Pinia，降低 mock 项目的依赖体积）
 * 负责：会话、参数、检索快照、UI 浮层、真实索引进度（Worker）、本地持久化。
 */

const STORAGE_KEY = 'sanguo-rag-studio:v1'

export const MODEL_OPTIONS = ['deepseek-ai/DeepSeek-V3'] as const

/** 壁纸文件在 MinIO，页面仍用站内 /wallpapers/ 地址，由接口转发 */
export function wallpaperUrl(file: string | undefined): string {
  return file ? import.meta.env.BASE_URL + 'wallpapers/' + file : ''
}

/** 最新传说/限定静态皮肤 */
export const WALLPAPERS = DYNAMIC_WALLPAPERS.map((w) => ({
  file: w.file,
  name: w.name,
  date: w.date,
  kind: w.kind ?? 'static',
  quality: w.quality,
}))

export function wallpaperMeta(file: string | undefined) {
  return WALLPAPERS.find((w) => w.file === file)
}

function pickWallpaper(existing: Session[]): string {
  const used = new Set(existing.map((s) => s.wallpaper).filter(Boolean))
  const unused = WALLPAPERS.filter((w) => !used.has(w.file))
  return unused[0]?.file ?? WALLPAPERS[existing.length % WALLPAPERS.length].file
}

export const DEFAULT_PARAMS: RagParams = {
  topK: 6,
  temperature: 0.6,
  threshold: 0.42,
  hybridAlpha: 0.65,
  rerank: false,
  model: 'deepseek-ai/DeepSeek-V3',
  chunkSize: 512,
  chapter: '',
  multiTurn: true,
}

interface Persisted {
  theme: Theme
  params: RagParams
  sessions: Session[]
  activeSessionId: string
  indexedAt: number
}

interface State {
  theme: Theme
  params: RagParams
  paramsDirty: boolean
  sessions: Session[]
  activeSessionId: string
  leftOpen: boolean
  rightOpen: boolean
  settingsOpen: boolean
  commandOpen: boolean
  flowOpen: boolean
  conceptsOpen: boolean
  sourceChunk: Chunk | null
  sourceScore: number | null
  sourceRank: number | null
  toasts: ToastItem[]
  isGenerating: boolean
  generationToken: number
  traceProgress: number
  activeTrace: TraceStep[]
  activeChunks: RetrievedChunk[]
  activeRewrittenQuery: string
  activeKeywords: string[]
  activeQueryText: string
  indexProgress: number
  indexToken: number
  indexedAt: number
  lastLatency: number
  /** 引擎统计（就绪后填充，驱动真实分块数展示） */
  engineStats: { chunkCount: number; chunkSize: number; ms: number } | null
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Persisted) : null
  } catch {
    return null
  }
}

function createSession(existing: Session[] = []): Session {
  return { id: uid(), title: '新的提问', createdAt: Date.now(), messages: [], wallpaper: pickWallpaper(existing) }
}

function blankMetrics() {
  return { latency: 0, tokens: 0, confidence: 0, contextTokens: 0 }
}

const saved = load()
const savedParams = { ...DEFAULT_PARAMS, ...(saved?.params ?? {}) }
if (!(MODEL_OPTIONS as readonly string[]).includes(savedParams.model)) {
  savedParams.model = DEFAULT_PARAMS.model
}

const state = reactive<State>({
  theme: saved?.theme ?? 'ink',
  params: savedParams,
  paramsDirty: false,
  sessions: saved?.sessions?.length
    ? saved.sessions.map((s, i) => ({
        ...s,
        wallpaper: WALLPAPERS.some((w) => w.file === s.wallpaper)
          ? s.wallpaper
          : WALLPAPERS[i % WALLPAPERS.length].file,
      }))
    : [createSession()],
  activeSessionId: saved?.activeSessionId ?? '',
  leftOpen: true,
  rightOpen: true,
  settingsOpen: false,
  commandOpen: false,
  flowOpen: false,
  conceptsOpen: false,
  sourceChunk: null,
  sourceScore: null,
  sourceRank: null,
  toasts: [],
  isGenerating: false,
  generationToken: 0,
  traceProgress: 0,
  activeTrace: [],
  activeChunks: [],
  activeRewrittenQuery: '',
  activeKeywords: [],
  activeQueryText: '',
  indexProgress: 0,
  indexToken: 0,
  indexedAt: saved?.indexedAt ?? Date.now(),
  lastLatency: 0,
  engineStats: null,
})

// 主题在启动时即刻落到 <html>，避免首帧闪烁
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = state.theme
}

if (!state.sessions.some((s) => s.id === state.activeSessionId)) {
  state.activeSessionId = state.sessions[0].id
}

function persist(): void {
  try {
    const data: Persisted = {
      theme: state.theme,
      params: { ...state.params },
      sessions: state.sessions,
      activeSessionId: state.activeSessionId,
      indexedAt: state.indexedAt,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* localStorage 不可用（隐私模式 / 配额满）时静默降级 */
  }
}

/** 参数变化做防抖持久化，并标记「下一次检索生效」 */
let persistTimer: ReturnType<typeof setTimeout> | undefined
let ignoreParamWatch = false
watch(
  () => state.params,
  () => {
    if (ignoreParamWatch) return
    state.paramsDirty = true
    clearTimeout(persistTimer)
    persistTimer = setTimeout(persist, 400)
  },
  { deep: true, flush: 'sync' },
)

const chunkCount = computed(
  () => state.engineStats?.chunkCount || estimateChunkCount(state.params.chunkSize),
)

// ---------- 真实索引引擎（Web Worker） ----------

function applyProgress(p: ProgressReport): void {
  // 分块阶段 0-1 → 2-60%，向量化阶段 0-1 → 60-99%
  const v = p.phase === 'chunk' ? 2 + p.value * 58 : 60 + p.value * 39
  state.indexProgress = Math.max(1, Math.min(99, Math.round(v)))
}

async function initEngine(): Promise<void> {
  state.indexProgress = 2
  try {
    if (API_MODE) {
      // 真实后端模式：以 Milvus 实际灌库的 chunkSize / 向量数为准，
      // 避免前端默认值与后端 .env 里的 chunkSize 不一致（例如 512 vs 520）
      const stats = await getIndexStatus()
      ignoreParamWatch = true
      state.params.chunkSize = stats.chunkSize
      ignoreParamWatch = false
      state.paramsDirty = false
      state.engineStats = { chunkCount: stats.vectorCount, chunkSize: stats.chunkSize, ms: 0 }
      state.indexProgress = 100
      state.indexedAt = Date.now()
      toast(`向量库就绪 · ${stats.vectorCount.toLocaleString('zh-CN')} 块 · ${stats.chapters} 回`, 'success')
      return
    }
    const s = await ensureEngine(state.params.chunkSize, applyProgress)
    state.engineStats = { chunkCount: s.chunkCount, chunkSize: s.chunkSize, ms: s.ms }
    state.indexProgress = 100
    state.indexedAt = Date.now()
    toast(`索引就绪 · ${s.chunkCount.toLocaleString('zh-CN')} 块${s.ms ? ' · ' + s.ms + 'ms' : ''}`, 'success')
  } catch (err) {
    state.indexProgress = 0
    toast(`索引引擎初始化失败：${err instanceof Error ? err.message : String(err)}`, 'warn')
  }
}

// 应用启动即建索引（首次约 1-2 秒，纯前端无网络依赖）
const API_MODE = import.meta.env.VITE_RAG_BACKEND === 'api'

void initEngine()

// chunkSize 变化 → 防抖后真实重建索引（分块数随之改变）
let reindexTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => state.params.chunkSize,
  (size) => {
    clearTimeout(reindexTimer)
    reindexTimer = setTimeout(() => {
      if (state.engineStats && state.engineStats.chunkSize !== size) void rebuildIndex()
    }, 800)
  },
)

function activeSession(): Session {
  let session = state.sessions.find((s) => s.id === state.activeSessionId)
  if (!session) {
    session = state.sessions[0] ?? createSession()
    if (!state.sessions.length) state.sessions.push(session)
    state.activeSessionId = session.id
  }
  return session
}

function toast(text: string, tone: ToastItem['tone'] = 'info'): void {
  const id = uid()
  state.toasts.push({ id, text, tone })
  setTimeout(() => {
    state.toasts = state.toasts.filter((t) => t.id !== id)
  }, 3200)
}

function setTheme(theme: Theme): void {
  state.theme = theme
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme
  persist()
}

function toggleTheme(): void {
  setTheme(state.theme === 'ink' ? 'paper' : 'ink')
}

function newSession(): void {
  const session = createSession(state.sessions)
  state.sessions.unshift(session)
  state.activeSessionId = session.id
  state.activeChunks = []
  state.activeTrace = []
  state.traceProgress = 0
  state.activeQueryText = ''
  state.activeRewrittenQuery = ''
  state.activeKeywords = []
  // 窄屏下不再强制弹出侧栏抽屉遮挡对话区
  persist()
  toast('已开启新的提问', 'success')
}

/** 手动换一张壁纸，从其余皮肤里随机抽，不按名单顺序走 */
function cycleWallpaper(): void {
  const session = activeSession()
  const pool = WALLPAPERS.filter((w) => w.file !== session.wallpaper)
  const choices = pool.length ? pool : WALLPAPERS
  session.wallpaper = choices[Math.floor(Math.random() * choices.length)].file
  toast('已切换壁纸 · ' + WALLPAPERS.find((w) => w.file === session.wallpaper)!.name, 'success')
  persist()
}

function switchSession(id: string): void {
  state.activeSessionId = id
  const session = activeSession()
  const last = [...session.messages].reverse().find((m) => m.role === 'assistant')
  state.activeChunks = last?.chunks ?? []
  state.activeTrace = last?.trace ?? []
  state.traceProgress = last?.trace.length ?? 0
  state.activeRewrittenQuery = last?.rewrittenQuery ?? ''
  state.activeKeywords = last?.keywords ?? []
  state.activeQueryText = [...session.messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  persist()
}

function deleteSession(id: string): void {
  if (state.sessions.length === 1) {
    toast('至少保留一个会话', 'warn')
    return
  }
  if (state.isGenerating && generatingSessionId === id) stopGeneration(true)
  const wasActive = state.activeSessionId === id
  state.sessions = state.sessions.filter((s) => s.id !== id)
  if (wasActive) switchSession(state.sessions[0].id)
  else persist()
}

function clearSession(): void {
  const session = activeSession()
  if (state.isGenerating && generatingSessionId === session.id) stopGeneration(true)
  session.messages = []
  session.title = '新的提问'
  state.activeChunks = []
  state.activeTrace = []
  state.traceProgress = 0
  state.activeKeywords = []
  state.activeRewrittenQuery = ''
  state.activeQueryText = ''
  persist()
  toast('当前会话已清空', 'success')
}

function openSource(chunk: Chunk, score: number | null = null, rank: number | null = null): void {
  state.sourceChunk = chunk
  state.sourceScore = score
  state.sourceRank = rank
}

function closeSource(): void {
  state.sourceChunk = null
  state.sourceScore = null
  state.sourceRank = null
}

function viewMessage(msg: Message): void {
  if (msg.role !== 'assistant' || !msg.chunks.length) {
    toast('该消息没有检索快照', 'warn')
    return
  }
  const session = activeSession()
  const idx = session.messages.findIndex((m) => m.id === msg.id)
  const user = [...session.messages.slice(0, idx)].reverse().find((m) => m.role === 'user')
  state.activeChunks = msg.chunks
  state.activeTrace = msg.trace
  state.traceProgress = msg.trace.length
  state.activeRewrittenQuery = msg.rewrittenQuery
  state.activeKeywords = msg.keywords ?? []
  state.activeQueryText = user?.content ?? ''
  state.rightOpen = true
  toast('已载入该轮检索快照', 'info')
}

let streamAbort: (() => void) | null = null
let generatingSessionId: string | null = null

function stopGeneration(silent = false): void {
  if (!state.isGenerating) return
  state.generationToken++
  for (const session of state.sessions) {
    const pending = [...session.messages].reverse().find(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming'),
    )
    if (!pending) continue
    pending.status = 'stopped'
    if (pending.content.includes('[')) markCited(pending)
    if (session.id === state.activeSessionId) state.activeChunks = pending.chunks
  }
  state.isGenerating = false
  generatingSessionId = null
  streamAbort?.()
  streamAbort = null
  persist()
  if (!silent) toast('已停止生成', 'warn')
}

/** [n] 对齐到已注入片段的序号；citations 保持按下标对应，cited 只标真正写进答案的 */
function markCited(answer: Message): void {
  const injected = answer.chunks.filter((c) => c.passed)
  const used = new Set<number>()
  for (const match of answer.content.matchAll(/\[(\d+)\]/g)) {
    const n = Number(match[1])
    if (n >= 1 && n <= injected.length) used.add(n)
  }
  answer.citations = injected.map((c) => c.id)
  for (const chunk of answer.chunks) chunk.cited = chunk.passed && used.has(chunk.rank)
}

function fillFollowups(answer: Message): void {
  const top = answer.chunks.find((c) => c.cited) ?? answer.chunks.find((c) => c.passed)
  answer.followups = top
    ? [`展开讲讲${top.chapter}《${top.chapterTitle}》`, `${top.chapter}里还有哪些相关情节？`]
    : []
}

/** 取当前问句之前最近 3 轮（最多 6 条），供多轮改写与生成承接 */
function recentHistory(session: Session, currentQuery: string): ChatTurn[] {
  if (!state.params.multiTurn) return []
  const turns: ChatTurn[] = []
  for (const m of session.messages) {
    if (m.role === 'user' && m.content.trim()) {
      turns.push({ role: 'user', content: m.content.trim() })
    } else if (
      m.role === 'assistant'
      && m.content.trim()
      && (m.status === 'done' || m.status === 'stopped')
    ) {
      turns.push({ role: 'assistant', content: m.content.trim() })
    }
  }
  if (turns.length && turns[turns.length - 1].role === 'user' && turns[turns.length - 1].content === currentQuery) {
    turns.pop()
  }
  return turns.slice(-6)
}

/** 发起一次问答：逐阶段点亮检索链路 → 流式打字机输出答案 */
async function ask(rawQuery: string, reuseLastUser = false): Promise<void> {
  const query = rawQuery.trim()
  if (!query || state.isGenerating) return
  state.isGenerating = true

  const session = activeSession()
  const sessionId = session.id
  generatingSessionId = sessionId
  state.activeTrace = []
  state.traceProgress = 0
  state.activeChunks = []
  state.activeKeywords = []
  state.activeRewrittenQuery = ''
  state.activeQueryText = query
  if (!reuseLastUser) {
    session.messages.push({
      id: uid(),
      role: 'user',
      content: query,
      createdAt: Date.now(),
      status: 'done',
      citations: [],
      chunks: [],
      trace: [],
      rewrittenQuery: '',
      metrics: blankMetrics(),
      followups: [],
    })
    if (session.messages.filter((m) => m.role === 'user').length === 1) {
      session.title = query.length > 16 ? `${query.slice(0, 15)}…` : query
    }
  }

  const history = recentHistory(session, query)

  // API 模式：真流式，后端 SSE 逐 token 推送，边收边渲染
  if (API_MODE) {
    const answer = reactive<Message>({
      id: uid(), role: 'assistant', content: '', createdAt: Date.now(), status: 'pending',
      citations: [], chunks: [], trace: [], rewrittenQuery: '', keywords: [], metrics: blankMetrics(), followups: [],
    })
    session.messages.push(answer)
    const token = ++state.generationToken
    let streaming = false
    streamAbort = streamRag(query, state.params, {
      onMeta(meta) {
        if (token !== state.generationToken) return
        answer.chunks = meta.chunks
        answer.citations = meta.citations
        answer.trace = meta.trace
        answer.rewrittenQuery = meta.rewrittenQuery
        answer.keywords = meta.keywords
        if (state.activeSessionId !== sessionId) return
        state.activeChunks = meta.chunks
        state.activeTrace = meta.trace
        state.traceProgress = meta.trace.length
        state.activeRewrittenQuery = meta.rewrittenQuery
        state.activeKeywords = meta.keywords
        state.activeQueryText = query
        state.paramsDirty = false
      },
      onDelta(text) {
        if (token !== state.generationToken) return
        if (!streaming) { streaming = true; answer.status = 'streaming' }
        answer.content += text
      },
      onDone(metrics, followups = []) {
        if (token !== state.generationToken) return
        const gen = answer.trace.find((step) => step.key === 'generate')
        if (gen && metrics.generateMs) gen.ms = metrics.generateMs
        markCited(answer)
        answer.followups = followups.length ? followups : answer.followups
        if (!answer.followups.length) fillFollowups(answer)
        answer.status = 'done'
        answer.metrics = metrics
        if (state.activeSessionId === sessionId) {
          state.activeChunks = answer.chunks
          state.activeKeywords = answer.keywords ?? []
          state.lastLatency = metrics.latency
        }
        state.isGenerating = false
        generatingSessionId = null
        streamAbort = null
        persist()
      },
      onError(message) {
        if (token !== state.generationToken) return
        toast(`流式生成失败：${message}`, 'warn')
        if (!answer.content) answer.content = `回答失败：${message}`
        answer.status = 'stopped'
        state.isGenerating = false
        generatingSessionId = null
        streamAbort = null
        persist()
      },
    }, history)
    return
  }

  // Mock 模式：本地引擎 + 打字机动画
  const result = await runRag(query, state.params, history).catch((err: unknown) => {
    toast(`检索引擎异常：${err instanceof Error ? err.message : String(err)}`, 'warn')
    return null
  })
  if (!result) {
    if (!reuseLastUser) session.messages.pop()
    state.isGenerating = false
    generatingSessionId = null
    return
  }
  const answer: Message = {
    id: uid(), role: 'assistant', content: '', createdAt: Date.now(), status: 'pending',
    citations: result.citations, chunks: result.chunks, trace: result.trace,
    rewrittenQuery: result.rewrittenQuery, keywords: result.keywords, metrics: result.metrics, followups: result.followups,
  }
  session.messages.push(answer)
  state.activeChunks = result.chunks
  state.activeTrace = result.trace
  state.activeRewrittenQuery = result.rewrittenQuery
  state.activeKeywords = result.keywords
  state.activeQueryText = query
  state.lastLatency = result.metrics.latency
  state.traceProgress = 0
  state.paramsDirty = false
  const token = ++state.generationToken
  for (let i = 0; i < result.trace.length; i++) {
    const step = result.trace[i]
    if (step.key === 'generate') break
    await sleep(step.ms === 0 ? 130 : Math.max(110, Math.min(step.ms * 1.5, 300)))
    if (token !== state.generationToken) { answer.status = 'stopped'; return }
    state.traceProgress = i + 1
  }
  state.traceProgress = result.trace.length
  answer.status = 'streaming'
  for (const piece of chunkAnswer(result.answer, 3)) {
    await sleep(15 + (piece.charCodeAt(0) % 6) * 3)
    if (token !== state.generationToken) { answer.status = 'stopped'; return }
    answer.content += piece
  }
  answer.status = 'done'
  state.isGenerating = false
  generatingSessionId = null
  persist()
}

function regenerate(): void {
  if (state.isGenerating) {
    toast('正在生成中，请先停止', 'warn')
    return
  }
  const session = activeSession()
  const idx = session.messages.map((m) => m.role).lastIndexOf('assistant')
  if (idx < 0) return
  const user = [...session.messages.slice(0, idx)].reverse().find((m) => m.role === 'user')
  if (!user) return
  session.messages.splice(idx, 1)
  void ask(user.content, true)
}

function copyText(text: string): void {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).then(
      () => toast('已复制到剪贴板', 'success'),
      () => toast('复制失败，请手动选择', 'warn'),
    )
  } else {
    toast('当前环境不支持剪贴板', 'warn')
  }
}

function setFeedback(msg: Message, value: 'up' | 'down'): void {
  msg.feedback = msg.feedback === value ? undefined : value
  toast(msg.feedback ? '感谢反馈，已记录' : '已撤销反馈', 'success')
}

/** 重建索引：API 模式重灌 Milvus；mock 模式在 Worker 内重建倒排与哈希向量 */
async function rebuildIndex(): Promise<void> {
  if (state.indexProgress > 0 && state.indexProgress < 100) return
  state.indexProgress = 2
  const token = ++state.indexToken
  toast(API_MODE ? '正在重灌 Milvus 向量库（重新分块 → 硅基流动 bge-m3 向量化）…' : '正在重建全量索引（重新分块 → 倒排 → 向量化）…', 'info')
  try {
    if (API_MODE) {
      const r = await apiRebuildIndex(state.params.chunkSize)
      if (token !== state.indexToken) return
      const stats = await getIndexStatus().catch(() => null)
      state.engineStats = { chunkCount: r.written, chunkSize: state.params.chunkSize, ms: 0 }
      state.indexProgress = 100
      state.indexedAt = Date.now()
      toast(`向量库重灌完成 · ${r.written.toLocaleString('zh-CN')} 块${stats ? ' · ' + stats.chapters + ' 回' : ''}`, 'success')
      persist()
      return
    }
    const s = await reindex(state.params.chunkSize, applyProgress)
    if (token !== state.indexToken) return
    state.engineStats = { chunkCount: s.chunkCount, chunkSize: s.chunkSize, ms: s.ms }
    state.indexProgress = 100
    state.indexedAt = Date.now()
    toast(`索引重建完成 · ${s.chunkCount.toLocaleString('zh-CN')} 块 · ${s.ms}ms`, 'success')
    persist()
  } catch (err) {
    state.indexProgress = 0
    toast(`索引重建失败：${err instanceof Error ? err.message : String(err)}`, 'warn')
  }
}

function resetParams(): void {
  const chunkSize = state.engineStats?.chunkSize ?? state.params.chunkSize
  Object.assign(state.params, DEFAULT_PARAMS, { chunkSize })
  state.paramsDirty = true
  toast('参数已恢复默认值', 'success')
  persist()
}

/** 引用角标 → 打开对应原文分块的溯源抽屉 */
/** 引用角标 → 打开原文分块；动态分块 id 不在静态 corpus 中，需先从本轮快照查找 */
function openCitation(
  index: number,
  citations: string[],
  chunks: RetrievedChunk[] = state.activeChunks,
): void {
  const id = citations[index - 1]
  const chunk = id ? chunks.find((c) => c.id === id) ?? getChunkById(id) : undefined
  if (!chunk) {
    toast('未找到该引用对应的原文', 'warn')
    return
  }
  openSource(chunk, null, index)
}

export function useWorkspace() {
  return {
    state,
    chunkCount,
    activeSession,
    wallpaperUrl,
    wallpaperMeta,
    toast,
    setTheme,
    toggleTheme,
    newSession,
    switchSession,
    deleteSession,
    clearSession,
    cycleWallpaper,
    openSource,
    closeSource,
    viewMessage,
    stopGeneration,
    ask,
    regenerate,
    copyText,
    setFeedback,
    rebuildIndex,
    resetParams,
    openCitation,
  }
}
