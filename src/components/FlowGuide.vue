<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state } = useWorkspace()

type Lane = 'index' | 'query'
interface Step {
  n: number
  title: string
  md: string
  desc: string
  code: string
  used: 'yes' | 'part' | 'no'
  note: string
}

const steps: Step[] = [
  { n: 1, title: '语料加载', md: '1.2 / 十二章 · 准备原始文档', desc: '读取《三国演义》原文，按「第X回」正则识别 120 回结构，保留回目、标题、人物、正文。', code: 'backend/app/chunking.py · CHAPTER_RE', used: 'yes', note: '120 回全部解析，共 608,315 字。' },
  { n: 2, title: '结构切块', md: '3.1 / 4.1 · 按章节边界切', desc: '先按回切大段，不跨回拼接，保证一块只讲一件事。', code: 'chunking.py · _emit_chapter()', used: 'yes', note: '回目是天然语义边界。' },
  { n: 3, title: '递归切片', md: '3.4 · RecursiveCharacterTextSplitter', desc: '分隔符优先级 \n\n → \n → 。！？；，→ 空格 → 字，按 520 字切，重叠 80 字，避免切断句子。', code: 'chunking.py · SEPARATORS / split_recursive(size, overlap)', used: 'yes', note: '手写递归切分，未用 LangChain，逻辑一致。' },
  { n: 4, title: '父子切块', md: '4.3 · Parent-Child Chunking', desc: '父块约 1040 字只存原文，子块 520 字带向量。检索命中子块后按 parent_id 回查父块补上下文。', code: 'chunking.py · parent_size=max(size*2,size+1) / milvus_client.py · get_parents()', used: 'yes', note: 'sanguo_chunks 1836 子块 + sanguo_parents 727 父块。' },
  { n: 5, title: '向量化', md: '2.2 / 5 章 · Embedding', desc: '硅基流动 BAAI/bge-m3 生成 1024 维向量。灌库时每批 10 条，并发 2 批。', code: 'backend/app/embedding.py · embed_texts() / embed_query()', used: 'yes', note: '1024 维，切换模型后需全量重建索引。' },
  { n: 6, title: '写入向量库', md: '5.2 · 向量数据库', desc: 'Docker Milvus 存子块向量与 metadata（回目、标题、parent_id），父块另存一张表。', code: 'backend/app/ingest.py · run_ingest() / milvus_client.py · upsert()', used: 'yes', note: 'Attu 3001 可看到两套三国集合。' },
  { n: 7, title: '查询改写', md: '6.2 · Query Processing', desc: '事件别名和死讯场景会补进检索词；人名只在问句用了字、号时补回本名，避免把云长、玄德撒进每一问。', code: 'backend/app/hybrid.py · NAME_ALIASES / EVENT_ALIASES / expand_query()', used: 'yes', note: '问「关羽怎么死的」会补上麦城，而不是华容道。' },
  { n: 8, title: '标量过滤', md: '七章 · Scalar Filtering', desc: '参数面板可选回目，按 chapter 字段同时过滤向量检索与 BM25 两路，先缩小范围再做语义匹配。', code: 'main.py · prepare_retrieval(chapter) / milvus_client.py · search(expr)', used: 'yes', note: '已补全为两路一致过滤；不选回目时全库检索。' },
  { n: 9, title: '向量检索', md: '6.2 · Dense Retrieval', desc: '问题向量与 Milvus 里 1836 个子块算余弦相似，取 Top 50。', code: 'milvus_client.py · search(output_fields 含 parent_id)', used: 'yes', note: '语义召回，找「意思相近」。' },
  { n: 10, title: '关键词检索', md: '6.2 / 十章 · Sparse Retrieval', desc: 'jieba 分词 + 中文二元组，BM25Okapi 打 回目+标题×2+正文，取 Top 50。', code: 'hybrid.py · tokenize() / get_bm25() / bm25_search()', used: 'yes', note: '字面召回，找「原词命中」。' },
  { n: 11, title: '混合检索 RRF', md: '十章 · Reciprocal Rank Fusion', desc: '两路排名按 1/(k+rank) 加权融合，k=60，权重由 hybridAlpha 控制（语义 / 关键词）。', code: 'hybrid.py · rrf_fuse(rankings, k=60, weights)', used: 'yes', note: '不是分数相加，是排名融合，更稳。' },
  { n: 12, title: 'Rerank 重排', md: '十一章 · Re-ranking', desc: '在 RRF 候选上叠加查询词覆盖率重新打分排序；参数面板可开关，关闭则直接用 RRF 分数。', code: 'hybrid.py · local_rerank() / main.py · prepare_retrieval(rerank)', used: 'yes', note: '本地轻量重排，不是 Cross-Encoder，不联网；只能调整已召回结果的顺序。' },
  { n: 13, title: 'Top-K 与父块回查', md: '6.5 / 4.3 · Top-K + Parent Lookup', desc: '按 topK 取最终块，回查父块原文，拼进上下文。你看到的「父块」就是这一步来的。', code: 'main.py · _store.get_parents(parent_ids) / ctx 组装', used: 'yes', note: '角标指向子块，答案依据父块，两边口径已在前端注明。' },
  { n: 14, title: 'Prompt 与生成', md: '1.2 / 十二章 · Augment + Generation', desc: '系统提示 + 父块上下文 + 问题，交给硅基流动 DeepSeek-V3 流式生成，答案带 [N] 角标可点开溯源。', code: 'backend/app/llm.py · generate_stream() / main.py · /api/query/stream (SSE)', used: 'yes', note: 'SSE 逐字输出，前端边收边渲染。' },
]

const lane = ref<Lane>('query')
const active = ref(8)
const list = computed(() => steps.filter((s) => (lane.value === 'index' ? s.n <= 6 : s.n >= 7)))
const current = computed(() => steps[active.value - 1])

function pick(n: number): void { active.value = n }
function move(d: number): void {
  const next = active.value + d
  if (next >= 1 && next <= steps.length) {
    active.value = next
    lane.value = next <= 6 ? 'index' : 'query'
  }
}
function jumpQuestion(): void {
  state.flowOpen = false
  state.commandOpen = true
}
</script>

<template>
  <Transition name="drawer">
    <div v-if="state.flowOpen" class="layer">
      <div class="veil" @click="state.flowOpen = false"></div>
      <section class="drawer" role="dialog" aria-modal="true" aria-label="RAG 流程演示">
        <header class="drawer-head">
          <div class="dh-title">
            <AppIcon name="branch" :size="17" class="gold" />
            <b class="serif">RAG 流程演示</b>
            <span class="eyebrow">HOW IT WORKS</span>
          </div>
          <button class="icon-btn" aria-label="关闭流程演示" @click="state.flowOpen = false">
            <AppIcon name="close" :size="16" />
          </button>
        </header>

        <div class="tabs">
          <button :class="{ on: lane === 'index' }" @click="lane = 'index'; active = 3">① 建库 Indexing</button>
          <button :class="{ on: lane === 'query' }" @click="lane = 'query'; active = 8">② 问答 Retrieval &amp; Generation</button>
        </div>

        <div class="body">
          <div class="intro">
            <p>这份工作台把参考 MD 里的 RAG 链路拆成 <b>14 步</b>。上面 6 步是离线建库，下面 8 步是每次提问实时跑的。点任意节点看它在项目里对应的代码和 MD 章节。</p>
            <div class="legend">
              <span><i class="dot yes"></i> 已实现</span>
              <span><i class="dot part"></i> 部分实现</span>
              <span><i class="dot no"></i> 未采用</span>
            </div>
          </div>

          <div class="flow">
            <template v-for="(s, i) in list" :key="s.n">
              <button class="node" :class="[s.used, { on: active === s.n }]" @click="pick(s.n)">
                <span class="num">{{ String(s.n).padStart(2, '0') }}</span>
                <span class="nt">{{ s.title }}</span>
                <span class="nmark">{{ s.used === 'yes' ? '✓' : s.used === 'part' ? '~' : '×' }}</span>
              </button>
              <div v-if="i < list.length - 1" class="arrow"><span></span></div>
            </template>
          </div>

          <div class="detail" :key="current.n">
            <div class="dh">
              <span class="badge">STEP {{ String(current.n).padStart(2, '0') }}</span>
              <h3 class="serif">{{ current.title }}</h3>
              <span class="tag" :class="current.used">{{ current.used === 'yes' ? '已用' : current.used === 'part' ? '部分' : '未用' }}</span>
            </div>
            <p class="md">对应 MD：{{ current.md }}</p>
            <p class="desc">{{ current.desc }}</p>
            <div class="code"><AppIcon name="scroll" :size="13" /> {{ current.code }}</div>
            <p class="note">{{ current.note }}</p>
          </div>

          <div class="verdict">
            <b>结论</b>
            <p>MD 的主要检索链路已落地。当前为完全本地化模式：<b>标量过滤</b>按回目同时作用于两路检索；<b>Rerank</b> 为本地词面重排（非 Cross-Encoder）；<b>LangChain</b> 未使用，切块与检索由纯 Python 实现。顶部书本按钮有逐条概念说明。</p>
          </div>
        </div>

        <footer class="foot">
          <button class="btn" :disabled="active === 1" @click="move(-1)">上一步</button>
          <span class="progress">{{ active }} / {{ steps.length }}</span>
          <button class="btn" :disabled="active === steps.length" @click="move(1)">下一步</button>
          <button class="btn btn-primary" @click="jumpQuestion">去提问</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.layer { position: fixed; inset: 0; z-index: 68; }
.veil { position: absolute; inset: 0; background: var(--backdrop-tint); animation: fadeIn .2s both; }
.drawer {
  position: absolute; right: 0; top: 0; bottom: 0;
  width: min(520px, 100%);
  display: flex; flex-direction: column;
  background: var(--surface);
  border-left: 1px solid var(--line-2);
  box-shadow: var(--shadow-lg);
}
.drawer-head { flex: none; height: 58px; display: flex; align-items: center; justify-content: space-between; padding: 0 14px 0 18px; border-bottom: 1px solid var(--line); }
.dh-title { display: flex; align-items: center; gap: 9px; }
.dh-title b { font-size: 16px; font-weight: 600; letter-spacing: .05em; }
.gold { color: var(--gold); }
.tabs { flex: none; display: flex; gap: 6px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
.tabs button { flex: 1; padding: 8px 6px; font-size: 11.5px; color: var(--ink-3); border: 1px solid var(--line); border-radius: 9px; background: var(--glass); transition: all var(--dur); }
.tabs button.on { color: var(--gold); border-color: var(--line-3); background: var(--gold-soft); font-weight: 600; }
.body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 18px 20px; }
.intro p { font-size: 12px; color: var(--ink-2); line-height: 1.8; }
.intro b { color: var(--gold); }
.legend { display: flex; gap: 14px; margin-top: 10px; font-size: 10.5px; color: var(--ink-3); }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.dot { width: 7px; height: 7px; border-radius: 50%; }
.dot.yes { background: var(--jade); } .dot.part { background: var(--gold); } .dot.no { background: var(--ink-4); }
.flow { display: flex; flex-direction: column; align-items: stretch; margin: 16px 0; }
.node { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 11px; border: 1px solid var(--line); border-left: 3px solid var(--line-3); border-radius: 9px; background: var(--glass); color: var(--ink-2); text-align: left; transition: all var(--dur); }
.node:hover { border-color: var(--line-3); background: var(--glass-hover); }
.node.yes { border-left-color: var(--jade); }
.node.part { border-left-color: var(--gold); }
.node.no { border-left-color: var(--ink-4); }
.node.on { background: var(--gold-soft); border-color: var(--gold); color: var(--ink); box-shadow: 0 0 0 1px var(--gold-soft); }
.node .num { font: 10.5px var(--font-mono); color: var(--ink-3); flex: none; }
.node .nt { flex: 1; font-size: 12.5px; font-weight: 500; }
.node .nmark { font-size: 12px; color: var(--jade); }
.node.part .nmark { color: var(--gold); }
.node.no .nmark { color: var(--ink-4); }
.arrow { height: 14px; display: flex; justify-content: center; }
.arrow span { width: 1px; height: 100%; background: var(--line-3); position: relative; }
.arrow span::after { content: ''; position: absolute; bottom: 0; left: -3px; border-left: 3.5px solid transparent; border-right: 3.5px solid transparent; border-top: 5px solid var(--line-3); }
.detail { padding: 14px; border: 1px solid var(--line-2); border-radius: var(--r-md); background: var(--glass); animation: fadeUp .28s var(--ease-out) both; }
.dh { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.badge { font: 10px var(--font-mono); letter-spacing: .12em; color: var(--gold); }
.dh h3 { font-size: 16px; font-weight: 600; }
.tag.yes { color: var(--jade); background: var(--jade-soft); }
.tag.part { color: var(--gold); }
.md { margin-top: 10px; font-size: 11px; color: var(--gold-2); }
.desc { margin-top: 8px; font-size: 12.5px; line-height: 1.85; color: var(--ink); }
.code { display: flex; align-items: center; gap: 7px; margin-top: 11px; padding: 8px 10px; border-radius: 8px; background: var(--bg-deep); border: 1px solid var(--line); font: 11px var(--font-mono); color: var(--ink-2); word-break: break-all; }
.note { margin-top: 10px; font-size: 11.5px; color: var(--ink-3); line-height: 1.7; }
.verdict { margin-top: 16px; padding: 12px 14px; border-left: 3px solid var(--cinnabar); border-radius: 8px; background: var(--cinnabar-soft); }
.verdict b { font-size: 12px; color: var(--cinnabar-2); }
.verdict p { margin-top: 6px; font-size: 11.5px; line-height: 1.8; color: var(--ink-2); }
.foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--line); }
.progress { flex: 1; text-align: center; font: 11px var(--font-mono); color: var(--ink-3); }
.drawer-enter-active, .drawer-leave-active { transition: opacity .28s var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; pointer-events: none; }
.drawer-enter-active .veil, .drawer-leave-active .veil, .drawer-enter-active .drawer, .drawer-leave-active .drawer { pointer-events: none; }
</style>
