import type { Chunk, RagParams, RetrievedChunk } from '@/types'

/**
 * 纯检索引擎（无副作用、无重依赖）—— 既被 Web Worker 调用，也被 rag.ts 复用改写逻辑。
 *
 * 与 mock v1 的区别：检索对象从 20 个精选片段换成全量 120 回（~1200 块），
 *  - 关键词分：2-gram 倒排 + idf 加权覆盖度（BM25 风格饱和）
 *  - 语义分：1024 维哈希 TF-IDF 伪向量余弦 + 概念空间邻近度
 *  - 重排：句子级覆盖度（cross-encoder 模拟），命中句即 highlight
 *  - 分块：按 chunkSize 动态切分（句级 overlap），重建索引真实生效
 */

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** FNV-1a：稳定伪随机源（结果可复现） */
export function hash(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function noise(seed: string): number {
  return (hash(seed) % 1000) / 1000
}

// ---------- 语料数据形状（public/full-corpus.json） ----------

export interface ParaData {
  text: string
  offset: number
  persons: string[]
  tokens: number
}

export interface ChapterData {
  no: number
  label: string
  title: string
  volume: string
  offset: number
  paras: ParaData[]
}

export interface FullCorpusData {
  version: number
  generatedAt: string
  meta: {
    totalChars: number
    chapterCount: number
    paragraphCount: number
    featuredCount: number
    tokenizer: string
  }
  chapters: ChapterData[]
  curated: Chunk[]
}

// ---------- 实体归一与概念（rag.ts 复用） ----------

export const ALIAS_PATTERN =
  /刘玄德|玄德|刘皇叔|皇叔|刘先主|先主|诸葛孔明|孔明|武侯|卧龙先生|卧龙|关云长|关公|云长|曹孟德|孟德|阿瞒|曹公|周郎|公瑾|赵子龙|子龙|仲达|司马仲达|阿斗|后主/g

export const ALIAS_MAP: Record<string, string> = {
  刘玄德: '刘备', 玄德: '刘备', 刘皇叔: '刘备', 皇叔: '刘备', 刘先主: '刘备', 先主: '刘备',
  诸葛孔明: '诸葛亮', 孔明: '诸葛亮', 武侯: '诸葛亮', 卧龙先生: '诸葛亮', 卧龙: '诸葛亮',
  关云长: '关羽', 关公: '关羽', 云长: '关羽',
  曹孟德: '曹操', 孟德: '曹操', 阿瞒: '曹操', 曹公: '曹操',
  周郎: '周瑜', 公瑾: '周瑜', 赵子龙: '赵云', 子龙: '赵云',
  仲达: '司马懿', 司马仲达: '司马懿', 阿斗: '刘禅', 后主: '刘禅',
}

/** 疑问词与礼貌词：改写时剔除 */
export const FILLER_PATTERN =
  /请问|麻烦|帮我|能不能|可否|说一下|说说|介绍|分析|解释|讲讲|到底|究竟|为什么|为何|何故|是什么|怎么回事|怎么样|如何|哪些|哪回|呢|吗|啊|？|\?|[，。！、；：「」『』“”‘’()（）\s]/g

/** 概念触发词：模拟 embedding 的语义空间 */
export const CONCEPT_TRIGGERS: Record<string, string[]> = {
  结义: ['结义', '结拜', '兄弟', '誓', '桃园'],
  忠义: ['义', '忠', '恩', '故旧', '信义'],
  识人: ['评价', '识人', '奸雄', '英雄', '看穿', '知人'],
  战略: ['战略', '格局', '规划', '对策', '隆中', '中原', '霸业'],
  火攻: ['火', '烧', '赤壁', '连营', '乌巢', '粮'],
  水攻: ['水', '淹', '襄江', '秋雨', '泛涨'],
  计谋: ['计', '谋', '借', '骗', '诱', '空城', '连环', '伏'],
  败亡: ['败', '亡', '死', '末路', '结局', '转折', '麦城'],
  托孤: ['托孤', '遗诏', '继位', '刘禅', '嗣子'],
  北伐: ['北伐', '五丈原', '将星', '祁山'],
  战役: ['战', '兵', '军', '胜负', '对阵', '突围'],
  心理战: ['心理', '多疑', '惊疑', '埋伏', '镇定', '谨慎'],
  天时: ['风', '雾', '天时', '天气', '雨雪', '东南'],
  三分: ['三分', '鼎足', '归一', '大势'],
  隐忍: ['隐忍', '蛰伏', '失箸', '掩饰'],
  荐才: ['求贤', '三顾', '荐', '草庐', '殷勤'],
  病逝: ['病', '归天', '星落', '陨'],
  才略: ['才', '智', '气量', '既生瑜'],
  总纲: ['开篇', '总纲', '主旨', '全书'],
  离间: ['离间', '反间', '连环计', '谍间'],
  胆识: ['胆', '单刀', '虎狼之穴', '万金之躯'],
}

/** 规范人物名（同步：scripts/build-corpus.mjs 的 PERSON_ALIASES 键） */
export const PERSON_NAMES: string[] = [
  '刘备', '关羽', '张飞', '诸葛亮', '曹操', '孙权', '周瑜', '赵云', '马超', '黄忠',
  '魏延', '姜维', '司马懿', '司马昭', '司马师', '董卓', '吕布', '貂蝉', '王允', '袁绍',
  '袁术', '刘表', '刘璋', '孙策', '孙坚', '鲁肃', '吕蒙', '陆逊', '黄盖', '甘宁',
  '太史慈', '庞统', '徐庶', '马谡', '杨修', '华佗', '于禁', '庞德', '张辽', '许褚',
  '徐晃', '典韦', '曹丕', '曹植', '孟获', '关平', '关兴', '张苞', '刘禅', '张角',
  '何进', '华雄', '颜良', '文丑', '许攸', '荀彧', '郭嘉', '贾诩', '程昱', '诸葛瑾',
  '蒋干', '蔡瑁', '张允', '周仓', '王甫', '廖化', '王平', '黄权', '糜芳', '孙乾',
  '简雍', '朱然', '潘璋', '马岱', '王双', '郝昭', '曹真', '曹爽', '夏侯惇', '夏侯渊',
  '曹仁', '曹洪', '满宠', '左慈', '陆抗', '孙皓', '邓艾', '钟会',
]

/**
 * 实体别名 → 规范名（索引侧归一）：原文写「玄德 / 孔明 / 懿」，
 * query 归一成「刘备 / 诸葛亮 / 司马懿」后，chunk 侧同样归一才能对上。
 */
const ENTITY_VARIANTS: Record<string, string[]> = {
  刘备: ['刘玄德', '玄德', '刘皇叔', '皇叔', '刘先主', '先主'],
  诸葛亮: ['诸葛孔明', '孔明', '武侯', '卧龙先生', '卧龙'],
  关羽: ['关云长', '关公', '云长'],
  曹操: ['曹孟德', '孟德', '阿瞒', '曹公'],
  周瑜: ['周郎', '公瑾'],
  赵云: ['赵子龙', '子龙'],
  司马懿: ['司马仲达', '仲达'],
  刘禅: ['阿斗', '后主'],
  孙权: ['仲谋'],
  马超: ['孟起'],
  黄忠: ['汉升'],
  魏延: ['文长'],
  姜维: ['伯约'],
  吕布: ['奉先', '温侯'],
  袁绍: ['本初'],
  鲁肃: ['子敬'],
  陆逊: ['伯言'],
  徐庶: ['元直'],
  张辽: ['文远'],
  郭嘉: ['奉孝'],
}

const ALIAS_REPLACEMENTS: [RegExp, string][] = Object.entries(ENTITY_VARIANTS)
  .flatMap(([canonical, variants]) =>
    variants.map((v) => [new RegExp(v, 'g'), canonical] as [RegExp, string]),
  )
  .sort((a, b) => b[0].source.length - a[0].source.length)

/** 实体归一（索引侧）：玄德 → 刘备、孔明 → 诸葛亮…… */
export function normalizeEntities(text: string): string {
  let t = text
  for (const [re, canonical] of ALIAS_REPLACEMENTS) t = t.replace(re, canonical)
  return t
}

// ---------- 文本工具 ----------

/** 中文按 2-gram 切分并计数（低成本近似分词），英文数字按词计 */
export function gramCounts(text: string): Map<string, number> {
  const clean = text.replace(/[^一-龥a-zA-Z0-9]/g, '')
  const counts = new Map<string, number>()
  const bump = (g: string) => counts.set(g, (counts.get(g) ?? 0) + 1)
  for (let i = 0; i < clean.length - 1; i++) bump(clean.slice(i, i + 2))
  for (const w of clean.match(/[a-zA-Z0-9]+/g) ?? []) bump(w)
  return counts
}

/** 句子切分（保留标点，供 overlap 与命中句高亮使用） */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？；])/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export interface RewrittenQuery {
  text: string
  keywords: string[]
  concepts: string[]
  /** [gram, tf] 列表，可直接结构化克隆传给 Worker */
  grams: [string, number][]
}

/** Query 改写：实体归一 → 去疑问词 → 关键词/概念/gram 扩展 */
export function rewriteQuery(raw: string, dictionary: string[]): RewrittenQuery {
  const normalized = raw.replace(ALIAS_PATTERN, (m) => ALIAS_MAP[m] ?? m)
  const text = normalized.replace(FILLER_PATTERN, '') || normalized
  const concepts = Object.entries(CONCEPT_TRIGGERS)
    .filter(([, triggers]) => triggers.some((t) => text.includes(t)))
    .map(([concept]) => concept)
  const grams = [...gramCounts(text).entries()]
  const keywords = dictionary.filter((kw) => kw.length >= 2 && text.includes(kw)).slice(0, 8)
  return { text, keywords, concepts, grams }
}

// ---------- 分块 ----------

interface EngineChunk {
  id: string
  chapter: string
  chapterNo: number
  chapterTitle: string
  volume: string
  text: string
  /** 实体归一后的文本（玄德→刘备），供词表命中与 gram 统计 */
  normText: string
  highlight: string
  tags: string[]
  keywords: string[]
  concepts: string[]
  offset: number
  tokens: number
  featured: boolean
  sentences: string[]
  gramTf: Map<string, number>
  vec: Float32Array
}

export interface EngineIndex {
  chunks: EngineChunk[]
  idf: Map<string, number>
  N: number
  avgLen: number
  chunkSize: number
  chars: number
}

export interface ProgressReport {
  phase: 'chunk' | 'embed'
  value: number
  detail: string
}

function conceptsOf(text: string): string[] {
  return Object.entries(CONCEPT_TRIGGERS)
    .filter(([, triggers]) => triggers.some((t) => text.includes(t)))
    .map(([c]) => c)
    .slice(0, 5)
}

function lastSentenceOf(text: string, maxLen = 90): string {
  const sents = splitSentences(text)
  for (let i = sents.length - 1; i >= 0; i--) {
    if (sents[i].length <= maxLen) return sents[i]
    if (sents[i].length > maxLen && i === sents.length - 1) return ''
  }
  return ''
}

/** 单回分块：段落合并到 ≥ chunkSize，块间携带一句 overlap 提升召回连续性 */
function chunkChapter(ch: ChapterData, size: number): EngineChunk[] {
  const chChars = ch.paras.reduce((s, p) => s + p.text.length, 0)
  const chTokens = ch.paras.reduce((s, p) => s + p.tokens, 0)
  const density = chChars > 0 ? chTokens / chChars : 0.98

  // 超长段落先按句切成 ~size 的单元，其余段落即单元
  const units: ParaData[] = []
  for (const p of ch.paras) {
    if (p.text.length <= size * 1.5) {
      units.push(p)
      continue
    }
    const sents = splitSentences(p.text)
    let win = ''
    let winOffset = p.offset
    for (const s of sents) {
      if (win.length && win.length + s.length > size) {
        units.push({
          text: win,
          offset: winOffset,
          persons: p.persons,
          tokens: Math.round(win.length * (p.tokens / p.text.length)),
        })
        win = ''
      }
      if (!win) winOffset = p.offset + Math.max(0, p.text.indexOf(s.slice(0, 8)))
      win += s
    }
    if (win) {
      units.push({
        text: win,
        offset: winOffset,
        persons: p.persons,
        tokens: Math.round(win.length * (p.tokens / p.text.length)),
      })
    }
  }

  const out: EngineChunk[] = []
  let buf: ParaData[] = []
  let bufOffset = 0
  let persons = new Set<string>()
  let overlap = ''

  const emit = () => {
    if (!buf.length) return
    const text = overlap + buf.map((u) => u.text).join('')
    const personsList = [...persons].slice(0, 6)
    out.push({
      id: `g${String(ch.no).padStart(3, '0')}-${out.length + 1}`,
      chapter: ch.label,
      chapterNo: ch.no,
      chapterTitle: ch.title,
      volume: ch.volume,
      text,
      normText: '',
      offset: bufOffset,
      tokens: buf.reduce((s, u) => s + u.tokens, 0) + Math.round(overlap.length * density),
      featured: false,
      highlight: '',
      tags: personsList,
      keywords: personsList,
      concepts: conceptsOf(text),
      sentences: splitSentences(text),
      gramTf: new Map(),
      vec: new Float32Array(0),
    })
    overlap = lastSentenceOf(text)
    buf = []
    persons = new Set()
  }

  for (const u of units) {
    if (!buf.length) bufOffset = u.offset
    buf.push(u)
    u.persons.forEach((p) => persons.add(p))
    if (buf.reduce((s, x) => s + x.text.length, 0) >= size) emit()
  }
  emit()
  return out
}

const VEC_DIMS = 1024

/** gram 哈希到固定维度（带符号），构成伪 embedding */
function hashDim(gram: string): { dim: number; sign: number } {
  const h = hash(gram)
  return { dim: h % VEC_DIMS, sign: (h >>> 16) & 1 ? 1 : -1 }
}

/** 构建全量索引：分块 → gram 统计与 df → idf 加权向量。onProgress 可选。 */
export function buildIndex(
  data: FullCorpusData,
  chunkSize: number,
  onProgress?: (p: ProgressReport) => void,
): EngineIndex {
  const chunks: EngineChunk[] = []

  // 1) 分块（含精选片段，保留其人工词表与高亮）
  const total = data.chapters.length
  data.chapters.forEach((ch, i) => {
    for (const c of chunkChapter(ch, chunkSize)) chunks.push(c)
    onProgress?.({
      phase: 'chunk',
      value: (i + 1) / (total + 1),
      detail: `${ch.label} · ${ch.title}`,
    })
  })
  for (const c of data.curated) {
    chunks.push({
      id: c.id,
      chapter: c.chapter,
      chapterNo: 0,
      chapterTitle: c.chapterTitle,
      volume: c.volume,
      text: c.text,
      normText: '',
      highlight: c.highlight,
      tags: c.tags,
      keywords: c.keywords,
      concepts: c.concepts,
      offset: c.offset,
      tokens: c.tokens,
      featured: true,
      sentences: splitSentences(c.text),
      gramTf: new Map(),
      vec: new Float32Array(0),
    })
  }

  // 2) 实体归一 + gram 统计 + 文档频率（精选片段把人工词表并入 gram 空间）
  const df = new Map<string, number>()
  for (const c of chunks) {
    c.normText = normalizeEntities(c.text)
    const gramSource =
      c.normText +
      c.chapterTitle +
      (c.featured ? c.keywords.join('') + c.tags.join('') + c.concepts.join('') : '')
    c.gramTf = gramCounts(gramSource)
    for (const g of c.gramTf.keys()) df.set(g, (df.get(g) ?? 0) + 1)
  }
  onProgress?.({ phase: 'embed', value: 0.15, detail: `倒排 ${df.size.toLocaleString()} 个 gram` })

  // 3) idf + 哈希向量
  const N = chunks.length
  const idf = new Map<string, number>()
  for (const [g, d] of df) idf.set(g, Math.log(1 + (N - d + 0.5) / (d + 0.5)))
  let sumLen = 0
  chunks.forEach((c, i) => {
    c.vec = new Float32Array(VEC_DIMS)
    for (const [g, tf] of c.gramTf) {
      const { dim, sign } = hashDim(g)
      c.vec[dim] += sign * (idf.get(g) ?? 1) * Math.sqrt(tf)
    }
    sumLen += c.text.length
    if (i % 200 === 0) {
      onProgress?.({ phase: 'embed', value: 0.15 + 0.85 * (i / N), detail: `向量化 ${i}/${N}` })
    }
  })

  return { chunks, idf, N, avgLen: sumLen / Math.max(N, 1), chunkSize, chars: data.meta.totalChars }
}

// ---------- 检索打分 ----------

export interface SearchOutcome {
  candidates: RetrievedChunk[]
  /** 引擎统计：候选扫描数 / 全库块数 / 真实耗时 */
  ms: number
  scanned: number
  total: number
}

function queryVector(rq: RewrittenQuery, idf: Map<string, number>): Float32Array {
  const v = new Float32Array(VEC_DIMS)
  for (const [g, tf] of rq.grams) {
    const { dim, sign } = hashDim(g)
    v[dim] += sign * (idf.get(g) ?? 1) * Math.sqrt(tf)
  }
  return v
}

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return 0
  return dot / Math.sqrt(na * nb)
}

/** 命中句：句子级 gram 覆盖度最高者，作为 highlight 与重排信号 */
function bestSentence(chunk: EngineChunk, rq: RewrittenQuery, idf: Map<string, number>) {
  const gramSet = new Map(rq.grams)
  let best = ''
  let bestCov = -1
  for (const s of chunk.sentences) {
    const counts = gramCounts(normalizeEntities(s))
    let cov = 0
    for (const [g] of gramSet) if (counts.has(g)) cov += idf.get(g) ?? 1
    if (cov > bestCov) {
      bestCov = cov
      best = s
    }
  }
  // 高亮过短时向后拼接一句，太长则截断
  let hl = best
  if (hl && hl.length < 24) {
    const idx = chunk.sentences.indexOf(hl)
    if (idx >= 0 && chunk.sentences[idx + 1]) hl = hl + chunk.sentences[idx + 1]
  }
  if (hl.length > 120) hl = `${hl.slice(0, 117)}……`
  return { highlight: hl, cov: bestCov }
}

/** 全量混合检索 + 可选重排；params 与 UI 面板一一对应 */
export function search(
  index: EngineIndex,
  rq: RewrittenQuery,
  params: RagParams,
): SearchOutcome {
  const t0 = performance.now()
  const { chunks, idf, N } = index

  const qvec = queryVector(rq, idf)
  // 只统计在语料中出现过的 query gram，避免无效 gram 稀释覆盖度
  let idfSum = 0
  for (const [g] of rq.grams) if (idf.has(g)) idfSum += idf.get(g) ?? 1
  idfSum = Math.max(idfSum, 1e-6)

  const scored: { c: EngineChunk; v: number; kw: number; score: number }[] = []
  for (const c of chunks) {
    // —— 关键词分：gram 覆盖度（idf 加权） + 词表命中率 ——
    let gramCov = 0
    for (const [g] of rq.grams) {
      if (!idf.has(g)) continue
      const tf = c.gramTf.get(g)
      if (tf) gramCov += (idf.get(g) ?? 1) * (tf / (tf + 0.8))
    }
    gramCov /= idfSum
    let kwHit = 0
    for (const k of rq.keywords) if (c.normText.includes(k)) kwHit++
    const kwNorm = Math.max(rwKeywordsOf(rq), 1)
    let kw = 0.1 + 0.9 * (0.62 * gramCov + 0.38 * (kwHit / kwNorm))

    // 精选片段：人工词表命中加权（保证预设问题稳定召回）
    if (c.featured) {
      let bonus = 0
      for (const word of c.keywords) if (rq.text.includes(word)) bonus += 0.14
      for (const tag of c.tags) if (rwHas(rq, tag)) bonus += 0.06
      kw = clamp(kw + Math.min(bonus, 0.42), 0, 0.98)
    }

    // —— 语义分：哈希向量余弦 + 概念空间邻近 + 稳定扰动 ——
    const cosLex = Math.max(0, cosine(qvec, c.vec))
    const shared = c.concepts.filter((x) => rq.concepts.includes(x)).length
    const conceptSim = rq.concepts.length ? shared / rq.concepts.length : 0.45
    const v = clamp(
      0.1 + 0.5 * cosLex + 0.32 * conceptSim + (noise(c.id + rq.text) - 0.5) * 0.06,
      0.02,
      0.97,
    )

    const score = clamp(params.hybridAlpha * v + (1 - params.hybridAlpha) * kw, 0, 0.99)
    if (score > 0.16) scored.push({ c, v, kw, score })
  }

  scored.sort((a, b) => b.score - a.score)
  const topN = Math.max(params.topK + 4, 10)
  const candidates = scored.slice(0, topN)

  // —— 句子级重排（cross-encoder 模拟） ——
  const seed = rq.text + params.hybridAlpha.toFixed(2)
  const mapped: RetrievedChunk[] = candidates.map((s, i) => {
    const { highlight, cov } = bestSentence(s.c, rq, idf)
    const sentCov = clamp((cov / idfSum) * 1.8, 0, 1)
    let titleHit = 0
    for (const [g] of rq.grams) if (idf.has(g) && s.c.chapterTitle.includes(g)) titleHit += idf.get(g) ?? 1
    const titleCov = clamp(titleHit / idfSum, 0, 1)
    const rr = params.rerank
      ? clamp(
          0.62 * s.score + 0.33 * sentCov + 0.1 * titleCov + 0.05 + (noise(seed + s.c.id) - 0.5) * 0.04,
          0,
          0.99,
        )
      : s.score
    const useScore = params.rerank ? rr : s.score
    return {
      id: s.c.id,
      chapter: s.c.chapter,
      chapterTitle: s.c.chapterTitle,
      volume: s.c.volume,
      text: s.c.text,
      highlight: s.c.featured && s.c.highlight ? s.c.highlight : highlight,
      tags: s.c.tags,
      keywords: s.c.keywords,
      concepts: s.c.concepts,
      offset: s.c.offset,
      tokens: s.c.tokens,
      vectorScore: s.v,
      keywordScore: s.kw,
      score: s.score,
      rerankScore: rr,
      rank: i + 1,
      passed: useScore >= params.threshold,
      cited: false,
    }
  })

  if (params.rerank) {
    mapped.sort((a, b) => b.rerankScore - a.rerankScore)
    mapped.forEach((c, i) => {
      c.rank = i + 1
      c.passed = c.rerankScore >= params.threshold
    })
  }

  return {
    candidates: mapped.slice(0, Math.max(params.topK, 4)),
    ms: Math.round((performance.now() - t0) * 10) / 10,
    scanned: N,
    total: N,
  }
}

function rwHas(rq: RewrittenQuery, word: string): boolean {
  return rq.text.includes(word) || rq.keywords.includes(word)
}

function rwKeywordsOf(rq: RewrittenQuery): number {
  return Math.max(rq.keywords.length, 1)
}