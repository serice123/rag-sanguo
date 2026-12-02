<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state } = useWorkspace()

type Status = 'yes' | 'part' | 'local' | 'no'

interface Concept {
  n: number
  name: string
  en: string
  idea: string
  where: string
  status: Status
  note: string
}

const statusText: Record<Status, string> = {
  yes: '已实现',
  part: '部分实现',
  local: '本地轻量实现',
  no: '未采用',
}

const concepts: Concept[] = [
  {
    n: 1, name: 'LangChain', en: 'RAG 开发框架', status: 'no',
    idea: '把文档加载、切块、向量化、检索、Prompt、LLM 串起来的工具箱。',
    where: '未引入依赖，等价组件由 backend/app 下纯 Python 手写',
    note: '框架不是 RAG 本身。这里的切块、检索、RRF 都是自己实现，逻辑与 LangChain 组件一一对应。',
  },
  {
    n: 2, name: '递归切片', en: 'Recursive Character Splitting', status: 'yes',
    idea: '按分隔符从粗到细逐级切分，超长才用更细的分隔符。',
    where: 'chunking.py · SEPARATORS / split_recursive()',
    note: '优先级 \n\n → \n → 。！？；，→ 空格 → 单字；默认 520 字一块、重叠 80 字，避免把句子拦腰截断。',
  },
  {
    n: 3, name: '父子切块', en: 'Parent-Child Chunking', status: 'yes',
    idea: '小块负责精准检索，大块负责补足上下文。',
    where: 'chunking.py · parent_size / milvus_client.py · get_parents()',
    note: '向量库只存约 520 字的子块；命中后按 parent_id 回查约 1040 字的父块，再交给大模型。',
  },
  {
    n: 4, name: '结构切块', en: 'Structure-Aware Chunking', status: 'part',
    idea: '按文档自身的章节、标题、段落切，而不是死按字数切。',
    where: 'chunking.py · CHAPTER_RE / iter_corpus_chunks()',
    note: '已按「第X回」切分并保留回目、回名；但原文没有更细的小标题，所以没有做三级标题路径。',
  },
  {
    n: 5, name: 'RAG 检索', en: 'Retrieval', status: 'yes',
    idea: '从知识库里找到真正能回答问题的内容，是整个 RAG 最关键的一步。',
    where: 'main.py · prepare_retrieval()',
    note: '检索错了，后面模型再强也只能基于错误资料作答，也就是 Garbage In, Garbage Out。',
  },
  {
    n: 6, name: '标量过滤', en: 'Scalar Filtering', status: 'yes',
    idea: '先用回目、年份、类别等明确字段缩小范围，再做语义检索。',
    where: 'main.py · prepare_retrieval() + milvus_client.py · search(chapter)',
    note: '参数面板可选「回目」，过滤同时作用于向量与 BM25 两路，trace 会显示实际过滤条件。',
  },
  {
    n: 7, name: '向量检索', en: 'Dense Retrieval', status: 'yes',
    idea: '把问题和原文都变成向量，找语义相近的内容。',
    where: 'embedding.py · embed_query() / milvus_client.py · search()',
    note: '硅基流动 BAAI/bge-m3，1024 维，COSINE 相似度，HNSW 索引；擅长「换个说法也能找到」。',
  },
  {
    n: 8, name: '关键词检索', en: 'BM25 / Sparse Retrieval', status: 'yes',
    idea: '按词项是否命中打分，综合考虑词频、词的稀有度和文档长度。',
    where: 'hybrid.py · tokenize() / get_bm25() / bm25_search()',
    note: 'jieba 分词 + 中文二元组，回目与回名重复加权；擅长人名、地名、编号等精确词。',
  },
  {
    n: 9, name: '混合检索 + RRF', en: 'Hybrid Search & Reciprocal Rank Fusion', status: 'yes',
    idea: '两路检索各给一个排名，用 1/(k+rank) 融合，而不是把不同量纲的分数直接相加。',
    where: 'hybrid.py · rrf_fuse(k=60, weights)',
    note: '参数 α 控制语义 / 关键词权重；两路都靠前的候选融合分最高，只在单路出现的会低一些。',
  },
  {
    n: 10, name: 'Rerank 重排', en: 'Re-ranking', status: 'local',
    idea: '在已召回候选上再算一次相关性，把真正相关的顶上来。',
    where: 'hybrid.py · local_rerank()；参数面板可开关',
    note: '为保持完全本地化，没有接云端 Cross-Encoder；改用「融合分 + 查询词覆盖率」做轻量重排，只调整已召回结果的顺序。',
  },
  {
    n: 11, name: 'Top-K', en: 'Top-K Results', status: 'yes',
    idea: '控制最终交给大模型的片段数量。',
    where: 'main.py · top = passed[:req.topK]',
    note: '先召回更大的候选池（topK×4，至少 20），阈值过滤后再取 Top-K；K 不是准确率。',
  },
]

const confusions = [
  {
    q: '递归 / 父子 / 结构切块，差在哪？',
    a: '递归切片看「分隔符」，父子切块看「层级」，结构切块看「文档结构」。本项目三者叠加：先按回（结构）切，再切父块与子块（父子），每一层内部用递归切分。',
  },
  {
    q: '向量检索和 BM25，谁更好？',
    a: '不是替代关系。向量擅长语义相近、口语化提问；BM25 擅长专有名词、数字和编号。所以这里两路都跑，再用 RRF 融合。',
  },
  {
    q: 'RRF 和 Rerank，差在哪？',
    a: 'RRF 融合的是「多路检索的排名」，无需统一分数；Rerank 是在融合之后，重新评估「问题与候选」的相关性。Rerank 只能重排已召回的结果，找不回第一阶段没召回的文档。',
  },
]

function openFlow(): void {
  state.conceptsOpen = false
  state.flowOpen = true
}
</script>

<template>
  <Transition name="modal">
    <div v-if="state.conceptsOpen" class="layer">
      <div class="veil" @click="state.conceptsOpen = false"></div>
      <section class="modal" role="dialog" aria-modal="true" aria-label="RAG 概念说明">
        <header class="modal-head">
          <div class="mh-title">
            <span class="seal" aria-hidden="true"><AppIcon name="book" :size="17" /></span>
            <div>
              <b class="serif">RAG 概念说明</b>
              <small>读完文档，再看项目是怎么落地的</small>
            </div>
          </div>
          <button class="icon-btn" aria-label="关闭概念说明" @click="state.conceptsOpen = false">
            <AppIcon name="close" :size="16" />
          </button>
        </header>

        <div class="modal-scroll">
          <p class="intro">
            这份说明对应《RAG 检索增强生成：LangChain、文本切块与检索策略》。核心只有一句话：
            <b>先把书切成可检索的小块，提问时先找资料，再让大模型基于资料回答。</b>
            检索落在本机 Milvus，向量和回答走硅基流动（bge-m3 与 DeepSeek-V3）。下面逐条对照。
          </p>

          <div class="stages">
            <div class="stage">
              <span class="eyebrow">第一阶段 · 离线</span>
              <b>Indexing 建库</b>
              <ol>
                <li>读取《三国演义》原文</li>
                <li>按「第X回」结构切块</li>
                <li>递归切分为子块 / 父块</li>
                <li>bge-m3 生成 1024 维向量</li>
                <li>写入 Milvus，父块另存</li>
              </ol>
            </div>
            <div class="stage">
              <span class="eyebrow">第二阶段 · 实时</span>
              <b>Retrieval &amp; Generation 问答</b>
              <ol>
                <li>查询改写（别名扩展）</li>
                <li>可选按回目标量过滤</li>
                <li>向量检索 + BM25 关键词检索</li>
                <li>RRF 融合，可选本地重排</li>
                <li>取 Top-K，回查父块拼上下文</li>
                <li>交给硅基流动 DeepSeek-V3 生成答案</li>
              </ol>
            </div>
          </div>

          <h3 class="sec-title">十一个知识点 × 本项目</h3>
          <div class="cards">
            <article v-for="c in concepts" :key="c.n" class="card" :class="c.status">
              <div class="card-top">
                <span class="no mono">{{ String(c.n).padStart(2, '0') }}</span>
                <b class="name">{{ c.name }}</b>
                <span class="badge">{{ statusText[c.status] }}</span>
              </div>
              <p class="en">{{ c.en }}</p>
              <p class="idea">{{ c.idea }}</p>
              <div class="where"><AppIcon name="file" :size="11" /> {{ c.where }}</div>
              <p class="note">{{ c.note }}</p>
            </article>
          </div>

          <h3 class="sec-title">三组最容易混的概念</h3>
          <div class="confusions">
            <div v-for="c in confusions" :key="c.q" class="confusion">
              <b>{{ c.q }}</b>
              <p>{{ c.a }}</p>
            </div>
          </div>

          <h3 class="sec-title">跟着一轮提问走一遍</h3>
          <ol class="walk">
            <li><b>改写：</b>问句里已经有本名时不再塞进全部字号；「关羽怎么死的」会补上「麦城」，「孔明」会补回「诸葛亮」。</li>
            <li><b>过滤：</b>如果你在参数面板选了「第三十八回」，就只在这一回里找，两路检索同时受限。</li>
            <li><b>召回：</b>向量路找语义相近的段落，BM25 路找字面命中的回目与人名。</li>
            <li><b>融合：</b>RRF 按两路排名算分，两路都靠前的候选排最前；打开重排后会再按查询词覆盖率微调顺序。</li>
            <li><b>取块：</b>阈值过滤后取 Top-K 子块，再按 parent_id 找回更完整的父块。</li>
            <li><b>生成：</b>父块原文 + 问题交给硅基流动 DeepSeek-V3，答案里的 [1] [2] 指向具体片段，可点开溯源。</li>
          </ol>

          <div class="tip">
            <AppIcon name="info" :size="13" />
            <p>
              文档第十五章还讲了 Recall / Precision / MRR / NDCG 等评估指标，本项目暂未内置离线评估脚本，
              所以不要用「感觉答得不错」代替评估；检索召回率才是 RAG 效果的上限。
            </p>
          </div>
        </div>

        <footer class="modal-foot">
          <span class="spacer"></span>
          <button class="btn" @click="openFlow"><AppIcon name="branch" :size="14" /> 打开流程演示</button>
          <button class="btn btn-primary" @click="state.conceptsOpen = false">知道了</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.layer { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 20px; }
.veil { position: absolute; inset: 0; background: var(--backdrop-tint); backdrop-filter: blur(3px); animation: fadeIn .2s both; }
.modal {
  position: relative;
  width: min(880px, 100%);
  max-height: min(86vh, 900px);
  display: flex; flex-direction: column;
  background: var(--glass-strong);
  border: 1px solid var(--line-2);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.modal-head {
  flex: none; display: flex; align-items: center; justify-content: space-between;
  padding: 14px 16px; border-bottom: 1px solid var(--line);
}
.mh-title { display: flex; align-items: center; gap: 10px; }
.mh-title b { display: block; font-size: 17px; letter-spacing: .06em; }
.mh-title small { display: block; margin-top: 3px; font-size: 10.5px; color: var(--ink-3); }
.seal {
  width: 34px; height: 34px; display: grid; place-items: center;
  border-radius: 9px; color: var(--gold); background: var(--gold-soft);
  border: 1px solid var(--line-2);
}
.modal-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 20px 24px; }

.intro { font-size: 12.5px; line-height: 1.9; color: var(--ink-2); }
.intro b { color: var(--gold); }

.stages { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.stage { padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--glass); }
.stage b { display: block; margin-top: 5px; font-size: 13px; }
.stage ol { margin: 9px 0 0 16px; display: flex; flex-direction: column; gap: 5px; }
.stage li { font-size: 11px; line-height: 1.6; color: var(--ink-3); }

.sec-title {
  margin: 24px 0 12px; padding-bottom: 8px;
  font-size: 13.5px; font-weight: 600; letter-spacing: .04em;
  border-bottom: 1px solid var(--line);
}
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.card {
  padding: 11px 12px; border-radius: var(--r-md);
  border: 1px solid var(--line); border-left: 3px solid var(--ink-4);
  background: var(--glass);
}
.card.yes { border-left-color: var(--jade); }
.card.part { border-left-color: var(--gold); }
.card.local { border-left-color: var(--violet); }
.card.no { border-left-color: var(--ink-4); }
.card-top { display: flex; align-items: center; gap: 7px; }
.card-top .no { font-size: 9.5px; color: var(--ink-4); }
.card-top .name { font-size: 12.5px; }
.badge {
  margin-left: auto; font-size: 9px; padding: 1px 6px; border-radius: 5px;
  color: var(--ink-3); border: 1px solid var(--line-2);
}
.card.yes .badge { color: var(--jade); background: var(--jade-soft); border-color: transparent; }
.card.part .badge { color: var(--gold); background: var(--gold-soft); border-color: transparent; }
.card.local .badge { color: var(--violet); border-color: var(--line-2); }
.en { margin-top: 4px; font-size: 9.5px; color: var(--ink-4); }
.idea { margin-top: 7px; font-size: 11.5px; line-height: 1.7; color: var(--ink); }
.where {
  margin-top: 8px; padding: 6px 8px; border-radius: 7px;
  background: var(--bg-deep); border: 1px solid var(--line);
  font: 10px var(--font-mono); color: var(--ink-2); word-break: break-all;
  display: flex; align-items: flex-start; gap: 5px;
}
.where :deep(svg) { flex: none; margin-top: 1px; color: var(--gold); }
.note { margin-top: 7px; font-size: 10.5px; line-height: 1.7; color: var(--ink-3); }

.confusions { display: flex; flex-direction: column; gap: 9px; }
.confusion { padding: 11px 13px; border-radius: var(--r-md); border: 1px solid var(--line); background: var(--glass); }
.confusion b { font-size: 12px; color: var(--gold); }
.confusion p { margin-top: 5px; font-size: 11.5px; line-height: 1.8; color: var(--ink-2); }

.walk { margin-left: 18px; display: flex; flex-direction: column; gap: 7px; }
.walk li { font-size: 11.5px; line-height: 1.8; color: var(--ink-2); }
.walk b { color: var(--ink); }

.tip {
  display: flex; gap: 8px; margin-top: 18px; padding: 11px 13px;
  border-radius: var(--r-md); background: var(--cinnabar-soft);
  border-left: 3px solid var(--cinnabar);
}
.tip :deep(svg) { flex: none; margin-top: 2px; color: var(--cinnabar-2); }
.tip p { font-size: 11px; line-height: 1.8; color: var(--ink-2); }

.modal-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
.spacer { flex: 1; }

.modal-enter-active, .modal-leave-active { transition: opacity .24s var(--ease); }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.modal-enter-active .modal, .modal-leave-active .modal { transition: transform .24s var(--ease-out); }
.modal-enter-from .modal, .modal-leave-to .modal { transform: translateY(10px) scale(.985); }

@media (max-width: 760px) {
  .stages, .cards { grid-template-columns: 1fr; }
  .layer { padding: 10px; }
  .modal { max-height: 90vh; }
}
</style>
