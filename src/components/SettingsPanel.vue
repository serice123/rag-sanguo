<script setup lang="ts">
import { ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { runRag } from '@/mock/rag'
import { CORPUS_META, CHAPTERS } from '@/mock/corpus'
import { MODEL_OPTIONS, useWorkspace } from '@/store/workspace'
import { getHealth, getIndexStatus, retrieveRag } from '@/api/client'

const { state, chunkCount, resetParams } = useWorkspace()

const apiMode = import.meta.env.VITE_RAG_BACKEND === 'api'
const backend = ref({ health: '检测中…', stats: '', ok: false })

async function refreshBackend(): Promise<void> {
  if (!apiMode) return
  try {
    const [h, s] = await Promise.all([getHealth(), getIndexStatus()])
    backend.value = {
      health: h.status === 'ok' ? (h.ollamaConfigured ? '硅基流动已配置' : '硅基流动未配置') : h.status,
      stats: `${s.vectorCount.toLocaleString('zh-CN')} 向量 · ${s.dim} 维 · ${s.chapters} 回`,
      ok: h.status === 'ok' && h.milvusConnected,
    }
  } catch {
    backend.value = { health: '后端离线', stats: '请先启动 FastAPI 与 Milvus', ok: false }
  }
}
void refreshBackend()

/** 用固定的示例问题实时试算当前参数（异步走真实引擎，参数生效可见） */
const preview = ref({
  candidates: 0,
  passed: 0,
  top: '—',
  topScore: 0,
  loading: false,
})

let previewTimer: ReturnType<typeof setTimeout> | undefined

async function runPreview(): Promise<void> {
  if (!state.settingsOpen || !state.engineStats) return
  preview.value.loading = true
  try {
    const result = apiMode
      ? await retrieveRag('桃园结义立了什么誓？', state.params)
      : await runRag('桃园结义立了什么誓？', state.params)
    preview.value = {
      candidates: result.chunks.length,
      passed: result.chunks.filter((c) => c.passed).length,
      top: result.chunks.find((c) => c.passed)?.chapter ?? result.chunks[0]?.chapter ?? '—',
      topScore: result.chunks.find((c) => c.passed)?.rerankScore ?? result.chunks[0]?.rerankScore ?? 0,
      loading: false,
    }
  } catch {
    preview.value.loading = false
  }
}

watch(
  () => ({ ...state.params, open: state.settingsOpen }),
  () => {
    if (!state.settingsOpen) return
    clearTimeout(previewTimer)
    previewTimer = setTimeout(() => void runPreview(), 320)
  },
)

const chunkSizes = [256, 512, 520, 1024]
</script>

<template>
  <Transition name="drawer">
    <div v-if="state.settingsOpen" class="layer">
      <div class="veil" @click="state.settingsOpen = false"></div>
      <section class="drawer slide-in-right" role="dialog" aria-modal="true" aria-label="检索参数">
        <header class="drawer-head">
          <div class="dh-title">
            <AppIcon name="sliders" :size="16" class="gold" />
            <b class="serif">检索参数</b>
            <span class="eyebrow">RAG CONFIG · {{ apiMode ? 'API' : 'MOCK' }}</span>
          </div>
          <button class="icon-btn" aria-label="关闭参数面板" @click="state.settingsOpen = false"><AppIcon name="close" :size="16" /></button>
        </header>

        <div class="drawer-scroll">
          <div class="notice" :class="{ dirty: state.paramsDirty }">
            <AppIcon :name="state.paramsDirty ? 'info' : 'check'" :size="14" />
            <span>{{ state.paramsDirty ? '参数已修改，将在下一次提问时生效' : '当前配置已应用于最近一次检索' }}</span>
          </div>

          <!-- 检索 -->
          <div class="group-title"><span class="eyebrow">RETRIEVAL · 检索</span></div>

          <div class="field">
            <div class="field-head"><label for="p-topk">TopK 召回数</label><b class="num">{{ state.params.topK }}</b></div>
            <input id="p-topk" v-model.number="state.params.topK" type="range" min="1" max="10" step="1" />
            <p>最终注入上下文的片段数量；系统会自动召回更大候选池再做重排，调大可覆盖更多回目。</p>
          </div>

          <div class="field">
            <div class="field-head"><label for="p-alpha">混合检索权重 α</label><b class="num">{{ state.params.hybridAlpha.toFixed(2) }}</b></div>
            <input id="p-alpha" v-model.number="state.params.hybridAlpha" type="range" min="0" max="1" step="0.05" />
            <p>语义 {{ (state.params.hybridAlpha * 100).toFixed(0) }}% / 关键词 {{ ((1 - state.params.hybridAlpha) * 100).toFixed(0) }}%。α=1 为纯向量检索，α=0 为纯字面匹配。</p>
          </div>

          <div class="field">
            <div class="field-head"><label for="p-threshold">相关度阈值</label><b class="num">{{ state.params.threshold.toFixed(2) }}</b></div>
            <input id="p-threshold" v-model.number="state.params.threshold" type="range" min="0.2" max="0.85" step="0.01" />
            <p>{{ apiMode ? '先按本轮最高分归一化。低于阈值的片段留在观测面板里标成未达标，不送进模型。第一名总会留下，调高阈值是在减少注入条数。' : '低于阈值的片段不会被注入上下文；阈值过高时模型会直接拒答。' }}</p>
          </div>

          <div v-if="apiMode" class="field">
            <div class="field-head"><label for="p-chapter">标量过滤 · 回目</label><b class="num">{{ state.params.chapter || '全部' }}</b></div>
            <select id="p-chapter" v-model="state.params.chapter" class="select">
              <option value="">全部 120 回</option>
              <option v-for="c in CHAPTERS" :key="c" :value="c">{{ c }}</option>
            </select>
            <p>按 <b>chapter</b> 字段先缩小检索范围，向量检索与 BM25 两路同时生效。选空则全库检索；选错回目可能直接排除正确答案。</p>
          </div>

          <div class="field switch-field">
            <div>
              <label for="p-rerank">{{ apiMode ? 'Rerank 重排（本地轻量）' : 'Cross-Encoder 重排' }}</label>
              <p>{{ apiMode ? '在 RRF 候选上叠加查询词覆盖率重新排序，不调用云端、不联网；关闭则直接按 RRF 分数排序。' : '用关键句命中度二次打分，关闭后按混合检索原始分排序。' }}</p>
            </div>
            <button
              id="p-rerank"
              class="switch"
              :class="{ on: state.params.rerank }"
              role="switch"
              :aria-checked="state.params.rerank"
              @click="state.params.rerank = !state.params.rerank"
            ><i></i></button>
          </div>

          <div class="field switch-field">
            <div>
              <label for="p-multiturn">多轮记忆</label>
              <p>{{ apiMode ? '开启后把最近 3 轮对话送给改写模型消解「他/后来呢」等指代，生成时再带最近 2 轮短上文；关闭则每问独立检索。' : '开启后用会话上文消解指代后再检索；关闭则每问独立。' }}</p>
            </div>
            <button
              id="p-multiturn"
              class="switch"
              :class="{ on: state.params.multiTurn }"
              role="switch"
              :aria-checked="state.params.multiTurn"
              @click="state.params.multiTurn = !state.params.multiTurn"
            ><i></i></button>
          </div>

          <!-- 生成 -->
          <div class="group-title"><span class="eyebrow">GENERATION · 生成</span></div>

          <div class="field">
            <div class="field-head"><label for="p-temp">Temperature</label><b class="num">{{ state.params.temperature.toFixed(1) }}</b></div>
            <input id="p-temp" v-model.number="state.params.temperature" type="range" min="0" max="1" step="0.1" />
            <p>{{ apiMode ? '只影响生成采样。答案仍然只依据本次注入的原文片段。' : '影响采样措辞与置信度：≥0.7 会追加「延伸解读」，≤0.2 采用保守解码。' }}</p>
          </div>

          <div class="field">
            <div class="field-head"><label for="p-model">生成模型{{ apiMode ? '（硅基流动 DeepSeek-V3）' : '（Mock）' }}</label></div>
            <select id="p-model" v-model="state.params.model" class="select">
              <option v-for="m in MODEL_OPTIONS" :key="m" :value="m">{{ m }}</option>
            </select>
            <p>{{ apiMode ? '真实调用硅基流动 DeepSeek-V3 生成，答案只依据召回的原文片段。' : '仅影响链路展示与答案标注，本地 mock 不发起任何网络请求。' }}</p>
          </div>

          <!-- 索引 -->
          <div class="group-title"><span class="eyebrow">INDEX · 索引</span></div>
          <div class="field">
            <div class="field-head"><label>切片大小</label><b class="num">{{ state.params.chunkSize }} chars</b></div>
            <div class="segmented">
              <button v-for="s in chunkSizes" :key="s" :class="{ on: state.params.chunkSize === s }" @click="state.params.chunkSize = s">
                {{ s }}
              </button>
            </div>
            <p>{{ apiMode ? 'Docker Milvus 向量库' : '全书 ' + CORPUS_META.totalChars.toLocaleString('zh-CN') + ' 字' }} → 当前索引 <b class="num">{{ chunkCount.toLocaleString('zh-CN') }}</b> 个分块。{{ apiMode ? '切换切片大小将重新灌库。' : '（本地真实统计）切换切片大小将自动重建全量索引。' }}</p>
            <div v-if="apiMode" class="notice" :class="{ dirty: !backend.ok }" style="margin-top:10px">
              <AppIcon :name="backend.ok ? 'check' : 'info'" :size="14" />
              <span>后端：{{ backend.health }} · {{ backend.stats }}</span>
            </div>
          </div>

          <!-- 实时试算 -->
          <div class="preview glass">
            <div class="preview-head">
              <AppIcon name="target" :size="13" /> 参数试算 · 「桃园结义立了什么誓？」
              <span v-if="preview.loading" class="preview-loading mono">RUN…</span>
            </div>
            <div class="preview-grid">
              <div><span class="dim">候选</span><b class="num">{{ preview.candidates }}</b></div>
              <div><span class="dim">达标注入</span><b class="num">{{ preview.passed }}</b></div>
              <div><span class="dim">首位回目</span><b>{{ preview.top }}</b></div>
              <div><span class="dim">首位得分</span><b class="num">{{ (preview.topScore * 100).toFixed(1) }}</b></div>
            </div>
            <p>调整上方滑块，这里的召回结果会立即变化（{{ apiMode ? 'Milvus 混合检索 + RRF' : '经由全量索引真实检索' }}）。</p>
          </div>
        </div>

        <footer class="drawer-foot">
          <button class="btn" @click="resetParams"><AppIcon name="refresh" :size="14" /> 恢复默认</button>
          <span class="spacer"></span>
          <button class="btn btn-primary" @click="state.settingsOpen = false">完成</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.layer { position: fixed; inset: 0; z-index: 65; }
.veil { position: absolute; inset: 0; background: var(--backdrop-tint); animation: fadeIn .25s both; }
.drawer {
  position: absolute; right: 0; top: 0; bottom: 0;
  width: min(410px, 100%);
  display: flex; flex-direction: column;
  background: var(--glass-strong);
  border-left: 1px solid var(--line-2);
  box-shadow: var(--shadow-lg);
}
.drawer-head { flex: none; height: 58px; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; border-bottom: 1px solid var(--line); }
.dh-title { display: flex; align-items: center; gap: 9px; }
.dh-title b { font-size: 16px; font-weight: 600; letter-spacing: .06em; }
.dh-title .eyebrow { font-size: 8.5px; padding: 2px 6px; border: 1px solid var(--line-2); border-radius: 4px; }
.gold { color: var(--gold); }

.drawer-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 20px 28px; }
.notice {
  display: flex; align-items: center; gap: 8px;
  padding: 9px 11px; border-radius: 9px;
  background: var(--jade-soft); border: 1px solid var(--line);
  color: var(--jade); font-size: 10.5px;
}
.notice.dirty { background: var(--gold-soft); color: var(--gold); }

.group-title { margin: 24px 0 10px; padding-bottom: 7px; border-bottom: 1px solid var(--line); }
.field { margin-bottom: 18px; }
.field-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px; }
.field-head label { font-size: 12.5px; font-weight: 500; }
.field-head b { font-size: 13px; color: var(--gold); }
.field p { font-size: 10px; line-height: 1.7; color: var(--ink-4); margin-top: 6px; }
.field p b { color: var(--ink-2); }

input[type='range'] {
  width: 100%; height: 4px; margin: 6px 0;
  appearance: none; -webkit-appearance: none;
  border-radius: 99px;
  background: linear-gradient(90deg, var(--cinnabar), var(--gold));
  outline: none; cursor: pointer;
}
input[type='range']::-webkit-slider-thumb {
  appearance: none; -webkit-appearance: none;
  width: 14px; height: 14px; border-radius: 50%;
  background: var(--ink); border: 3px solid var(--cinnabar);
  box-shadow: 0 2px 8px rgba(0, 0, 0, .3);
}
input[type='range']::-moz-range-thumb {
  width: 10px; height: 10px; border-radius: 50%;
  background: var(--ink); border: 3px solid var(--cinnabar);
}
input[type='range']:focus-visible { outline: 2px solid var(--gold); outline-offset: 5px; }

.switch-field { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.switch-field p { margin-top: 4px; }
.switch {
  width: 38px; height: 22px; flex: none;
  border-radius: 99px; padding: 2px;
  background: var(--surface-3); border: 1px solid var(--line-2);
  transition: all var(--dur) var(--ease);
}
.switch i { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--ink-3); transition: all var(--dur) var(--ease); }
.switch.on { background: var(--cinnabar); border-color: var(--cinnabar); }
.switch.on i { transform: translateX(16px); background: #fff4e6; }

.select {
  width: 100%; height: 34px; padding: 0 10px;
  border-radius: 9px; border: 1px solid var(--line-2);
  background: var(--surface-2); color: var(--ink);
  font: 12px var(--font-mono);
  outline: none;
}
.select:focus { border-color: var(--gold); }

.segmented { display: flex; gap: 6px; }
.segmented button {
  flex: 1; height: 32px; border-radius: 8px;
  border: 1px solid var(--line-2); background: var(--glass);
  color: var(--ink-3); font: 11px var(--font-mono);
  transition: all var(--dur) var(--ease);
}
.segmented button:hover { color: var(--ink); }
.segmented button.on { color: var(--gold); border-color: var(--gold); background: var(--gold-soft); }

.preview { border-radius: var(--r-md); padding: 12px 13px; margin-top: 6px; }
.preview-head { display: flex; align-items: center; gap: 7px; font-size: 10.5px; color: var(--gold); }
.preview-loading { margin-left: auto; font-size: 9px; color: var(--jade); letter-spacing: .1em; }
.preview-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px 12px; margin-top: 12px; }
.preview-grid div { display: flex; flex-direction: column; }
.preview-grid .dim { font-size: 9.5px; }
.preview-grid b { font-size: 14px; font-weight: 600; }
.preview > p { margin-top: 10px; font-size: 9.5px; color: var(--ink-4); }

.drawer-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
.spacer { flex: 1; }
.drawer-enter-active, .drawer-leave-active { transition: opacity .28s var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }
</style>
