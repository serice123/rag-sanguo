/**
 * 全量语料构建脚本：D:/rag-sanguo/三国演义.txt → public/full-corpus.json
 *
 * 产出内容：
 *  - meta      全书统计（字数 / 回目 / 段落数）
 *  - chapters  120 回 × 段落数组（text / 人物标签 / 真实 token 数 / 原文偏移）
 *  - curated   20 个精选片段（来自 src/mock/curated.json，token 重算为真实值）
 *
 * 运行时分块（chunkSize）由 Worker 内的 engine 完成，本脚本只提供段落级原料。
 * 人物别名组须与 src/mock/engine.ts 的 PERSON_ALIASES 保持同步（两处注释互指）。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const RAW_PATH = join(ROOT, '三国演义.txt')
const CURATED_PATH = join(ROOT, 'src', 'mock', 'curated.json')
const OUT_PATH = join(ROOT, 'public', 'full-corpus.json')

const { encode } = require('gpt-tokenizer') // cl100k_base，与浏览器端计数保持同源

/** 卷别映射（与精选片段的 volume 字段对齐） */
const VOLUMES = [
  { max: 20, name: '卷一 · 汉末风云' },
  { max: 40, name: '卷二 · 群雄逐鹿' },
  { max: 60, name: '卷三 · 赤壁鏖兵' },
  { max: 90, name: '卷四 · 三分天下' },
  { max: 120, name: '卷五 · 北伐归晋' },
]
function volumeOf(no) {
  return VOLUMES.find((v) => no <= v.max).name
}

/** 中文数字 → 阿拉伯数字（支持到 120 足够） */
function cnToInt(s) {
  const digit = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  if (/^\d+$/.test(s)) return Number(s)
  let total = 0
  let current = 0
  for (const ch of s) {
    if (ch in digit) {
      current = current * 10 + digit[ch]
    } else if (ch === '十') {
      current = current === 0 ? 1 : current
      total += current * 10
      current = 0
    } else if (ch === '百') {
      current = current === 0 ? 1 : current
      total += current * 100
      current = 0
    }
  }
  return total + current
}

/** 人物别名组：键为规范名，值为文本中常见写法（同步：src/mock/engine.ts） */
const PERSON_ALIASES = {
  刘备: ['刘备', '玄德', '刘皇叔', '先主', '刘玄德'],
  关羽: ['关羽', '云长', '关公', '关云长'],
  张飞: ['张飞', '翼德'],
  诸葛亮: ['诸葛亮', '孔明', '武侯', '卧龙', '诸葛孔明'],
  曹操: ['曹操', '孟德', '阿瞒', '曹公', '曹孟德'],
  孙权: ['孙权', '仲谋'],
  周瑜: ['周瑜', '公瑾', '周郎'],
  赵云: ['赵云', '子龙', '赵子龙'],
  马超: ['马超', '孟起'],
  黄忠: ['黄忠', '汉升'],
  魏延: ['魏延', '文长'],
  姜维: ['姜维', '伯约'],
  司马懿: ['司马懿', '仲达'],
  司马昭: ['司马昭', '子上'],
  司马师: ['司马师', '子元'],
  董卓: ['董卓', '董太师'],
  吕布: ['吕布', '奉先', '温侯'],
  貂蝉: ['貂蝉'],
  王允: ['王允', '王司徒'],
  袁绍: ['袁绍', '本初'],
  袁术: ['袁术', '公路'],
  刘表: ['刘表', '景升'],
  刘璋: ['刘璋', '季玉'],
  孙策: ['孙策', '伯符'],
  孙坚: ['孙坚', '文台'],
  鲁肃: ['鲁肃', '子敬'],
  吕蒙: ['吕蒙', '子明'],
  陆逊: ['陆逊', '伯言'],
  黄盖: ['黄盖', '公覆'],
  甘宁: ['甘宁', '兴霸'],
  太史慈: ['太史慈', '子义'],
  庞统: ['庞统', '凤雏', '士元'],
  徐庶: ['徐庶', '元直'],
  马谡: ['马谡', '幼常'],
  杨修: ['杨修', '德祖'],
  华佗: ['华佗', '元化'],
  于禁: ['于禁', '文则'],
  庞德: ['庞德', '令明'],
  张辽: ['张辽', '文远'],
  许褚: ['许褚', '仲康'],
  徐晃: ['徐晃', '公明'],
  典韦: ['典韦'],
  曹丕: ['曹丕', '子桓'],
  曹植: ['曹植', '子建'],
  孟获: ['孟获'],
  关平: ['关平'],
  关兴: ['关兴', '安国'],
  张苞: ['张苞'],
  刘禅: ['刘禅', '阿斗', '后主'],
  张角: ['张角', '天公将军'],
  何进: ['何进', '大将军'],
  华雄: ['华雄'],
  颜良: ['颜良'],
  文丑: ['文丑'],
  许攸: ['许攸', '子远'],
  荀彧: ['荀彧', '文若'],
  郭嘉: ['郭嘉', '奉孝'],
  贾诩: ['贾诩', '文和'],
  程昱: ['程昱', '仲德'],
  诸葛瑾: ['诸葛瑾', '子瑜'],
  蒋干: ['蒋干', '子翼'],
  蔡瑁: ['蔡瑁'],
  张允: ['张允'],
  周仓: ['周仓'],
  王甫: ['王甫'],
  廖化: ['廖化', '元俭'],
  王平: ['王平'],
  黄权: ['黄权', '公衡'],
  糜芳: ['糜芳'],
  孙乾: ['孙乾', '公祐'],
  简雍: ['简雍', '宪和'],
  朱然: ['朱然', '义封'],
  潘璋: ['潘璋', '文珪'],
  马岱: ['马岱'],
  王双: ['王双'],
  郝昭: ['郝昭', '伯道'],
  曹真: ['曹真', '子丹'],
  曹爽: ['曹爽', '昭伯'],
  夏侯惇: ['夏侯惇', '元让'],
  夏侯渊: ['夏侯渊', '妙才'],
  曹仁: ['曹仁', '子孝'],
  曹洪: ['曹洪', '子廉'],
  满宠: ['满宠', '伯宁'],
  左慈: ['左慈', '元放'],
  陆抗: ['陆抗', '幼节'],
  孙皓: ['孙皓', '元宗'],
  邓艾: ['邓艾', '士载'],
  钟会: ['钟会', '士季'],
}

const personsOf = (text) => {
  const hits = []
  for (const [canonical, variants] of Object.entries(PERSON_ALIASES)) {
    if (variants.some((v) => text.includes(v))) hits.push(canonical)
  }
  return hits
}

// ---------- 解析原著 ----------
const raw = readFileSync(RAW_PATH, 'utf-8')
const chapterRe = /^第([一二三四五六七八九十百零〇\d]+)回\s*(.*)$/

const chapters = []
let current = null
let offset = 0
for (const line of raw.split('\n')) {
  const m = chapterRe.exec(line.trim())
  if (m && line.trim().length < 40) {
    const no = cnToInt(m[1])
    current = { no, label: `第${m[1]}回`, title: m[2].trim(), volume: volumeOf(no), offset, paras: [] }
    chapters.push(current)
  } else {
    const t = line.trim()
    if (current && t && t.length > 20) {
      current.paras.push({ text: t, offset })
    }
  }
  offset += line.length + 1
}

if (chapters.length !== 120) {
  console.warn(`⚠ 回目数异常：${chapters.length}（应为 120）`)
}

// ---------- token 计数（真实 cl100k 分词） ----------
let encoded = 0
const TOKENS = new Map() // text → token count（去重复段落缓存）
function tokensOf(text) {
  let n = TOKENS.get(text)
  if (n === undefined) {
    n = encode(text).length
    TOKENS.set(text, n)
    encoded++
  }
  return n
}

const chapterData = chapters.map((ch) => ({
  no: ch.no,
  label: ch.label,
  title: ch.title,
  volume: ch.volume,
  offset: ch.offset,
  paras: ch.paras.map((p) => ({
    text: p.text,
    offset: p.offset,
    persons: personsOf(p.text),
    tokens: tokensOf(p.text),
  })),
}))

// ---------- 精选片段（token 重算为真实值） ----------
const curatedRaw = JSON.parse(readFileSync(CURATED_PATH, 'utf-8'))
const curated = curatedRaw.chunks.map((c) => ({ ...c, tokens: tokensOf(c.text) }))

// ---------- 汇总输出 ----------
const paraCount = chapterData.reduce((sum, ch) => sum + ch.paras.length, 0)
const out = {
  version: 2,
  generatedAt: new Date().toISOString(),
  meta: {
    totalChars: raw.length,
    chapterCount: chapterData.length,
    paragraphCount: paraCount,
    featuredCount: curated.length,
    tokenizer: 'cl100k_base',
  },
  chapters: chapterData,
  curated,
}

mkdirSync(dirname(OUT_PATH), { recursive: true })
writeFileSync(OUT_PATH, JSON.stringify(out), 'utf-8')

const tokenTotal = chapterData.reduce(
  (sum, ch) => sum + ch.paras.reduce((s, p) => s + p.tokens, 0),
  0,
)
console.log('✅ 全量语料已生成 public/full-corpus.json')
console.log(`   回目 ${chapterData.length} · 段落 ${paraCount} · 原文 ${raw.length.toLocaleString()} 字`)
console.log(`   全书 tokens ≈ ${tokenTotal.toLocaleString()}（cl100k，逐段真实计数）`)
console.log(`   人物标注示例：第1回前5段 → ${JSON.stringify(chapterData[0].paras.slice(0, 5).map((p) => p.persons))}`)
console.log(`   精选片段 tokens 修正示例：c001 ${curated.find((c) => c.id === 'c001').tokens}（原为估算值）`)