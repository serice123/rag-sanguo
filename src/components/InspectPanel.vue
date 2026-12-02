<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state, openSource, toast } = useWorkspace()

const hasSnapshot = computed(() => state.activeChunks.length > 0)
const passed = computed(() => state.activeChunks.filter((c) => c.passed).length)
const cited = computed(() => state.activeChunks.filter((c) => c.cited).length)
const citedRanks = computed(() => state.activeChunks.filter((c) => c.cited).map((c) => c.rank))
const contextTokens = computed(
  () => state.activeChunks.filter((c) => c.passed).reduce((sum, c) => sum + c.tokens, 0) + 64,
)
const confidence = computed(() => {
  const list = state.activeChunks.filter((c) => c.passed)
  if (!list.length) return 0
  return list.reduce((sum, c) => sum + c.rerankScore, 0) / list.length
})

const keywordChips = computed(() => state.activeKeywords)

const STEP_ICONS: Record<string, string> = {
  rewrite: 'sparkles',
  embed: 'cpu',
  retrieve: 'search',
  rerank: 'filter',
  context: 'layers',
  generate: 'zap',
}

function stepState(index: number): string {
  const finished = !state.isGenerating && state.activeTrace.length > 0 && state.traceProgress >= state.activeTrace.length
  if (finished) return 'done'
  if (index < state.traceProgress - 1) return 'done'
  if (index === state.traceProgress - 1) return 'current'
  return 'waiting'
}

function stepTime(step: { key: string; ms: number }): string {
  if (step.key === 'rerank' && step.ms === 0) return 'SKIP'
  return step.ms > 0 ? `${step.ms} ms` : '…'
}

function barWidth(score: number): string {
  const value = Number.isFinite(score) ? score : 0
  return `${Math.max(0, Math.min(100, value * 100))}%`
}

function showChunk(id: string): void {
  const chunk = state.activeChunks.find((c) => c.id === id)
  if (chunk) openSource(chunk, chunk.rerankScore, chunk.rank)
}

function onCitationChip(n: number): void {
  const chunk = state.activeChunks.find((c) => c.cited && c.rank === n)
  if (chunk) openSource(chunk, chunk.rerankScore, chunk.rank)
  else toast('该引用来自扩展上下文', 'info')
}
</script>

<template>
  <aside class="inspect" :class="{ 'is-open': state.rightOpen }" aria-label="检索观测面板">
    <div class="inspect-head">
      <div class="head-title">
        <AppIcon name="branch" :size="15" class="gold" />
        <b class="serif">检索观测</b>
        <span class="eyebrow">TRACE</span>
      </div>
      <button class="flow-link" type="button" title="打开 RAG 流程演示" @click="state.flowOpen = true">
        <AppIcon name="branch" :size="14" /> 流程演示
      </button>
      <button class="icon-btn" aria-label="关闭观测面板" @click="state.rightOpen = false">
        <AppIcon name="close" :size="15" />
      </button>
    </div>

    <div class="inspect-scroll">
      <!-- 空态 -->
      <div v-if="!hasSnapshot" class="empty fade-in">
        <div class="empty-seal serif" aria-hidden="true">觀</div>
        <h3 class="serif">尚未开始检索</h3>
        <p>发起一次提问后，这里会完整呈现<br />查询改写（含多轮消解）→ 向量化 → 混合检索 → 重排 → 生成<br />的每一步耗时与召回依据。</p>
        <ul>
          <li><AppIcon name="eye" :size="13" /> 链路耗时逐节点可视</li>
          <li><AppIcon name="target" :size="13" /> 语义分 / 关键词分可对照</li>
          <li><AppIcon name="quote" :size="13" /> 点击片段直达原文</li>
        </ul>
      </div>

      <template v-else>
        <!-- 查询改写 -->
        <section class="section">
          <div class="sec-head"><span class="eyebrow">01 · QUERY REWRITE</span><span class="dim mono">实体归一</span></div>
          <div class="rewrite glass">
            <div class="q-row"><span class="q-label">原始</span><span class="q-text">{{ state.activeQueryText || '—' }}</span></div>
            <div class="q-arrow"><AppIcon name="arrow-right" :size="12" /> 多轮消解 · 别名扩展</div>
            <div class="q-row"><span class="q-label gold">改写</span><span class="q-text serif rewritten">{{ state.activeRewrittenQuery || '—' }}</span></div>
            <div v-if="keywordChips.length" class="kw-row">
              <span v-for="k in keywordChips" :key="k" class="tag">{{ k }}</span>
            </div>
          </div>
        </section>

        <!-- 链路 -->
        <section class="section">
          <div class="sec-head"><span class="eyebrow">02 · PIPELINE</span><span class="dim mono">{{ state.traceProgress }}/{{ state.activeTrace.length }}</span></div>
          <ol class="pipeline">
            <li
              v-for="(step, i) in state.activeTrace"
              :key="step.key"
              :class="[stepState(i), { skipped: step.key === 'rerank' && step.ms === 0 }]"
            >
              <span class="node">
                <AppIcon v-if="stepState(i) === 'done'" name="check" :size="12" />
                <AppIcon v-else :name="STEP_ICONS[step.key] || 'info'" :size="12" />
              </span>
              <div class="step-body">
                <div class="step-top">
                  <b>{{ step.label }}</b>
                  <span class="mono ms">{{ stepTime(step) }}</span>
                </div>
                <small>{{ step.detail }}</small>
                <div v-if="stepState(i) === 'current'" class="step-progress"><i></i></div>
              </div>
            </li>
          </ol>
        </section>

        <!-- 指标 -->
        <section class="section">
          <div class="sec-head"><span class="eyebrow">03 · METRICS</span><span class="dim mono">本轮</span></div>
          <div class="metric-grid">
            <div class="metric"><span class="dim">总延迟</span><b class="num">{{ state.lastLatency }}</b><small>ms</small></div>
            <div class="metric"><span class="dim">上下文</span><b class="num">{{ contextTokens }}</b><small>tokens</small></div>
            <div class="metric"><span class="dim">达标 / 候选</span><b class="num">{{ passed }}/{{ state.activeChunks.length }}</b><small>片段</small></div>
            <div class="metric"><span class="dim">平均置信</span><b class="num">{{ (confidence * 100).toFixed(0) }}</b><small>%</small></div>
          </div>
        </section>

        <!-- 召回片段 -->
        <section class="section">
          <div class="sec-head">
            <span class="eyebrow">04 · RETRIEVED CHUNKS</span>
            <span class="dim mono">{{ cited }} 已引用</span>
          </div>

          <div class="legend">
            <span><i class="lv"></i> 语义分</span>
            <span><i class="lk"></i> 关键词分</span>
            <span class="dim">阈值 {{ state.params.threshold.toFixed(2) }}</span>
          </div>

          <div
            v-for="c in state.activeChunks"
            :key="c.id"
            class="chunk glass"
            :class="{ passed: c.passed, cited: c.cited }"
            role="button"
            tabindex="0"
            :aria-label="`查看 ${c.chapter} 原文片段`"
            @click="showChunk(c.id)"
            @keydown.enter="showChunk(c.id)"
          >
            <div class="chunk-top">
              <span class="rank mono">#{{ String(c.rank).padStart(2, '0') }}</span>
              <b class="chapter serif">{{ c.chapter }}</b>
              <span v-if="c.cited" class="badge cite-badge">引用 {{ c.rank }}</span>
              <span v-else-if="!c.passed" class="badge muted-badge">未达标</span>
              <span class="score num">{{ (c.rerankScore * 100).toFixed(1) }}</span>
            </div>
            <div class="chunk-title">{{ c.chapterTitle }}</div>
            <div class="chunk-excerpt serif">{{ c.highlight }}</div>

            <div class="bars">
              <div class="bar-row"><span class="bar-label">V</span><div class="bar"><i class="lv" :style="{ width: barWidth(c.vectorScore) }"></i></div><span class="bar-val num">{{ c.vectorScore.toFixed(2) }}</span></div>
              <div class="bar-row"><span class="bar-label">K</span><div class="bar"><i class="lk" :style="{ width: barWidth(c.keywordScore) }"></i></div><span class="bar-val num">{{ c.keywordScore.toFixed(2) }}</span></div>
            </div>

            <div class="chunk-foot">
              <span class="mono">{{ c.id }} · offset {{ c.offset }}</span>
              <span class="open"><AppIcon name="external" :size="12" /> 溯源</span>
            </div>
          </div>
        </section>

        <!-- 引用速览 -->
        <section v-if="citedRanks.length" class="section">
          <div class="sec-head"><span class="eyebrow">05 · CITATIONS</span></div>
          <div class="citation-row">
            <button v-for="n in citedRanks" :key="n" class="cite-chip" @click="onCitationChip(n)">
              <span class="mono">[{{ n }}]</span> 查看原文
            </button>
          </div>
        </section>
      </template>
    </div>

    <div class="inspect-foot">
      <button class="btn" @click="state.settingsOpen = true">
        <AppIcon name="sliders" :size="14" /> 检索参数
        <span class="spacer"></span>
        <span class="mono dim">K={{ state.params.topK }} · α={{ state.params.hybridAlpha.toFixed(2) }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.inspect {
  width: 358px; min-width: 0;
  border-left: 1px solid var(--line);
  background: var(--glass-strong);
  display: flex; flex-direction: column;
  position: relative; z-index: 20;
  overflow: hidden;
}
.inspect-head {
  flex: none; height: 46px;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--line);
}
.head-title { display: flex; align-items: center; gap: 8px; }
.head-title b { font-size: 13.5px; font-weight: 600; letter-spacing: .05em; }
.head-title .eyebrow { font-size: 8.5px; padding: 1px 5px; border: 1px solid var(--line-2); border-radius: 4px; }
.gold { color: var(--gold); }

.inspect-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 13px 20px; }
.inspect-foot { flex: none; padding: 9px 12px; border-top: 1px solid var(--line); }
.inspect-foot .btn { width: 100%; justify-content: flex-start; }
.spacer { flex: 1; }

.empty { text-align: center; padding: 46px 12px; }
.empty-seal {
  width: 72px; height: 72px; margin: 0 auto 20px;
  display: grid; place-items: center;
  border: 1px solid var(--line-2); border-radius: 14px;
  color: var(--gold); font-size: 38px;
  background: var(--gold-soft);
  transform: rotate(-5deg);
  box-shadow: inset 0 0 0 4px var(--glass);
}
.empty h3 { font-size: 18px; font-weight: 600; }
.empty p { margin-top: 10px; font-size: 11.5px; line-height: 1.9; color: var(--ink-3); }
.empty ul { margin-top: 24px; display: flex; flex-direction: column; gap: 10px; text-align: left; max-width: 230px; margin-inline: auto; }
.empty li { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--ink-2); }
.empty li :deep(svg) { color: var(--gold); }

.section { margin-bottom: 22px; animation: fadeUp .4s var(--ease-out) both; }
.sec-head { display: flex; align-items: center; justify-content: space-between; padding: 0 3px 8px; }
.sec-head .mono { font-size: 9.5px; }

.rewrite { border-radius: var(--r-md); padding: 11px 12px; }
.q-row { display: flex; align-items: flex-start; gap: 8px; }
.q-label { flex: none; font-size: 9.5px; color: var(--ink-4); padding-top: 2px; width: 24px; }
.q-label.gold { color: var(--gold); }
.q-text { font-size: 11.5px; color: var(--ink-2); line-height: 1.6; word-break: break-all; }
.q-text.rewritten { color: var(--ink); font-size: 13px; }
.q-arrow { display: flex; align-items: center; gap: 6px; margin: 7px 0 7px 32px; font-size: 9.5px; color: var(--ink-4); }
.q-arrow :deep(svg) { color: var(--gold); }
.kw-row { display: flex; flex-wrap: wrap; gap: 5px; margin: 10px 0 0 32px; }
.kw-row .tag { font-size: 9.5px; }

.pipeline { position: relative; }
.pipeline li { display: flex; gap: 10px; position: relative; padding-bottom: 13px; }
.pipeline li::before {
  content: ''; position: absolute;
  left: 11px; top: 24px; bottom: -2px;
  width: 1px; background: var(--line-2);
}
.pipeline li:last-child::before { display: none; }
.pipeline li.done::before { background: var(--gold); }
.node {
  width: 23px; height: 23px; flex: none;
  display: grid; place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--ink-4);
  position: relative; z-index: 1;
  transition: all var(--dur) var(--ease);
}
.pipeline li.done .node { color: var(--bg); background: var(--gold); border-color: var(--gold); }
.pipeline li.current .node { color: var(--gold); border-color: var(--gold); box-shadow: 0 0 0 4px var(--gold-soft); animation: pulse 1.6s infinite; }
.pipeline li.skipped .node { opacity: .5; }
.step-body { flex: 1; min-width: 0; padding-top: 1px; }
.step-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.step-top b { font-size: 11.5px; font-weight: 500; color: var(--ink-3); }
.pipeline li.done .step-top b, .pipeline li.current .step-top b { color: var(--ink); }
.ms { font-size: 9.5px; color: var(--ink-4); }
.pipeline li.current .ms { color: var(--gold); }
.step-body small { display: block; font-size: 9.5px; color: var(--ink-4); line-height: 1.55; margin-top: 2px; }
.step-progress { height: 2px; border-radius: 99px; background: var(--line); margin-top: 6px; overflow: hidden; }
.step-progress i { display: block; width: 38%; height: 100%; background: var(--gold); animation: shimmer 1.1s linear infinite; background-size: 200% 100%; }

.metric-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.metric {
  padding: 9px 10px; border-radius: 9px;
  border: 1px solid var(--line); background: var(--glass);
  display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap;
}
.metric .dim { font-size: 9.5px; width: 100%; }
.metric b { font-size: 17px; font-weight: 600; color: var(--ink); }
.metric small { font-size: 9px; color: var(--ink-4); }

.legend { display: flex; align-items: center; gap: 12px; padding: 0 3px 8px; font-size: 9.5px; color: var(--ink-3); }
.legend span { display: inline-flex; align-items: center; gap: 4px; }
.legend i { width: 8px; height: 3px; border-radius: 2px; display: inline-block; }
.lv { background: var(--violet); }
.lk { background: var(--jade); }

.chunk {
  border-radius: var(--r-md); padding: 10px 11px 8px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: all var(--dur) var(--ease);
  border-left: 2px solid transparent;
}
.chunk:hover { border-color: var(--line-3); background: var(--glass-hover); transform: translateY(-1px); }
.chunk.cited { border-left-color: var(--gold); }
.chunk:not(.passed) { opacity: .58; }
.chunk-top { display: flex; align-items: center; gap: 7px; }
.rank { font-size: 9.5px; color: var(--ink-4); }
.chapter { font-size: 12px; font-weight: 600; color: var(--gold); }
.badge { font-size: 9px; padding: 1px 5px; border-radius: 4px; }
.cite-badge { background: var(--gold-soft); color: var(--gold); border: 1px solid var(--line-2); }
.muted-badge { color: var(--ink-4); border: 1px solid var(--line); }
.score { margin-left: auto; font-size: 12.5px; font-weight: 600; }
.chunk-title { font-size: 9.5px; color: var(--ink-4); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chunk-excerpt {
  font-size: 11.5px; color: var(--ink-2); line-height: 1.65;
  margin-top: 7px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.bars { margin-top: 9px; display: flex; flex-direction: column; gap: 4px; }
.bar-row { display: flex; align-items: center; gap: 6px; }
.bar-label { font: 9px var(--font-mono); color: var(--ink-4); width: 8px; }
.bar { flex: 1; height: 3px; border-radius: 99px; background: var(--line); overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 99px; transition: width .5s var(--ease-out); }
.bar-val { font-size: 9px; color: var(--ink-4); width: 26px; text-align: right; }
.chunk-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; font-size: 9px; color: var(--ink-4); }
.open { display: inline-flex; align-items: center; gap: 3px; color: var(--gold); opacity: 0; transition: opacity var(--dur); }
.chunk:hover .open { opacity: 1; }

.citation-row { display: flex; flex-wrap: wrap; gap: 6px; }
.cite-chip {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 5px 9px; border-radius: 7px;
  border: 1px solid var(--line-2); background: var(--gold-soft);
  color: var(--ink-2); font-size: 10.5px;
  transition: all var(--dur) var(--ease);
}
.cite-chip:hover { color: var(--ink); border-color: var(--gold); }
.cite-chip .mono { color: var(--gold); }

@media (max-width: 1180px) {
  .inspect {
    position: fixed; right: 0; top: 62px; bottom: 0;
    width: 360px; z-index: 45;
    background: var(--glass-strong);
    box-shadow: var(--shadow-lg);
    transform: translateX(102%);
    transition: transform .32s var(--ease);
  }
  .inspect.is-open { transform: none; }
}
@media (max-width: 420px) { .inspect { width: 100%; } }
</style>
