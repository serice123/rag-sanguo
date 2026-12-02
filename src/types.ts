/** 全站共享类型定义 —— mock 层与视图层的契约 */

export type Theme = 'ink' | 'paper'
export type Role = 'user' | 'assistant'
export type MessageStatus = 'pending' | 'streaming' | 'done' | 'stopped'

/** 知识库中的一个原文分块 */
export interface Chunk {
  id: string
  chapter: string
  chapterTitle: string
  volume: string
  text: string
  highlight: string
  tags: string[]
  keywords: string[]
  concepts: string[]
  offset: number
  tokens: number
  /** 父子切块：命中子块对应的完整父块原文（API 模式由后端回传） */
  parentText?: string
}

/** 一次检索命中后的分块，附带可解释的各路得分 */
export interface RetrievedChunk extends Chunk {
  vectorScore: number
  keywordScore: number
  score: number
  rerankScore: number
  rank: number
  /** 是否达到相关度阈值、被实际注入上下文 */
  passed: boolean
  /** 是否被本轮答案引用 */
  cited: boolean
}

export type TraceKey = 'rewrite' | 'embed' | 'retrieve' | 'rerank' | 'context' | 'generate'

export interface TraceStep {
  key: TraceKey
  label: string
  detail: string
  ms: number
}

/** 参数面板中的可调项，修改后直接作用于下一次检索 */
export interface RagParams {
  topK: number
  temperature: number
  threshold: number
  hybridAlpha: number
  rerank: boolean
  model: string
  chunkSize: number
  /** 标量过滤：按回目缩小检索范围，空字符串表示全部回目 */
  chapter: string
  /** 多轮记忆：用上文消解指代，并给生成带短上下文 */
  multiTurn: boolean
}

/** 发给后端的对话上文（不含本轮问句） */
export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface MessageMetrics {
  latency: number
  tokens: number
  confidence: number
  contextTokens: number
  /** 答案生成阶段耗时；流式结束后回填到链路节点 */
  generateMs?: number
}

export interface Message {
  id: string
  role: Role
  content: string
  createdAt: number
  status: MessageStatus
  /** 引用顺序即答案中 [1] [2] 的编号 */
  citations: string[]
  chunks: RetrievedChunk[]
  trace: TraceStep[]
  rewrittenQuery: string
  /** 本轮检索实际补上的别名，观测面板直接展示 */
  keywords?: string[]
  metrics: MessageMetrics
  followups: string[]
  feedback?: 'up' | 'down'
}

export interface Session {
  id: string
  title: string
  createdAt: number
  messages: Message[]
  /** 当前会话使用的三国杀壁纸文件名（public/wallpapers 下），不同会话自动分配不同图 */
  wallpaper?: string
}

export interface ToastItem {
  id: string
  text: string
  tone: 'info' | 'success' | 'warn'
}

export interface PresetQuestion {
  id: string
  icon: string
  label: string
  hint: string
  query: string
  /** 预置的高质量答案，含 [n] 引用角标 */
  answer: string
  citations: string[]
  followups: string[]
}

/** 一次完整 RAG 调用的结果 */
export interface RagResult {
  rewrittenQuery: string
  keywords: string[]
  chunks: RetrievedChunk[]
  trace: TraceStep[]
  answer: string
  citations: string[]
  followups: string[]
  metrics: MessageMetrics
}
