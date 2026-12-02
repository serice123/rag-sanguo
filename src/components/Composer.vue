<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state, ask, stopGeneration, toast } = useWorkspace()
const draft = ref('')
const box = ref<HTMLTextAreaElement | null>(null)

function autoGrow(): void {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 150)}px`
}

function resetHeight(): void {
  if (box.value) box.value.style.height = 'auto'
}

function submit(): void {
  const text = draft.value.trim()
  if (!text) return
  if (state.isGenerating) {
    toast('正在生成中，可点击右侧按钮停止', 'warn')
    return
  }
  draft.value = ''
  resetHeight()
  void ask(text)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submit()
  }
}

function focus(): void {
  box.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <div class="composer-wrap">
    <div class="composer glass" :class="{ busy: state.isGenerating }">
      <div class="scope-line">
        <span class="scope chip"><AppIcon name="book" :size="12" /> 全本 · 120 回</span>
        <span class="scope-hint dim">答案仅基于检索到的原文片段</span>
      </div>

      <textarea
        ref="box"
        v-model="draft"
        rows="1"
        class="input"
        placeholder="向《三国演义》问一个问题……例如：桃园结义立了什么誓？"
        aria-label="输入问题"
        :disabled="false"
        @input="autoGrow"
        @keydown="onKeydown"
      ></textarea>

      <div class="bottom-line">
        <div class="hints">
          <span class="param-chip"><AppIcon name="layers" :size="12" /> TopK <b class="num">{{ state.params.topK }}</b></span>
          <span class="param-chip"><AppIcon name="target" :size="12" /> α <b class="num">{{ state.params.hybridAlpha.toFixed(2) }}</b></span>
          <span class="param-chip" v-if="state.paramsDirty"><span class="status-dot is-busy"></span> 参数待生效</span>
        </div>
        <div class="actions">
          <span class="kbd-hint"><span class="kbd">Enter</span> 发送 <span class="kbd">Shift+Enter</span> 换行</span>
          <button
            v-if="state.isGenerating"
            class="icon-btn stop-btn"
            aria-label="停止生成"
            title="停止生成"
            @click="stopGeneration"
          >
            <AppIcon name="stop" :size="15" />
          </button>
          <button v-else class="send-btn btn btn-primary" :disabled="!draft.trim()" aria-label="发送问题" @click="submit">
            <AppIcon name="send" :size="15" /> <span>问策</span>
          </button>
        </div>
      </div>
    </div>
    <p class="disclaimer">检索使用 Milvus 混合检索，回答由硅基流动 DeepSeek-V3 依据原文片段生成</p>
  </div>
</template>

<style scoped>
.composer-wrap { padding: 6px 26px 14px; flex: none; }
.composer {
  max-width: 860px; margin: 0 auto;
  border-radius: var(--r-lg);
  border-color: var(--line-2);
  background: var(--glass-strong);
  box-shadow: var(--shadow-sm);
  padding: 12px 14px 10px;
  transition: border-color var(--dur), box-shadow var(--dur);
}
.composer:focus-within { border-color: var(--gold); box-shadow: 0 0 0 3px var(--gold-soft), var(--shadow-sm); }
.composer.busy { border-color: var(--cinnabar); }

.scope-line { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.scope { padding: 3px 9px; font-size: 10.5px; color: var(--gold); border-color: var(--line-2); background: var(--gold-soft); }
.scope-hint { font-size: 10px; }

.input {
  display: block; width: 100%;
  min-height: 42px; max-height: 150px;
  padding: 4px 2px;
  resize: none;
  border: 0; outline: 0; background: transparent;
  color: var(--ink);
  font-size: 14px; line-height: 1.7;
}
.input::placeholder { color: var(--ink-4); }

.bottom-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; }
.hints, .actions { display: flex; align-items: center; gap: 8px; }
.param-chip {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 10px; color: var(--ink-3);
  padding: 3px 7px; border-radius: 6px;
  border: 1px solid var(--line);
}
.param-chip b { color: var(--ink-2); font-size: 10px; }
.param-chip :deep(svg) { color: var(--gold); }
.kbd-hint { font-size: 9.5px; color: var(--ink-4); display: flex; align-items: center; gap: 4px; }
.kbd-hint .kbd { height: 17px; font-size: 9px; min-width: 0; padding: 0 4px; }
.send-btn { min-height: 32px; padding: 0 15px; border-radius: 9px; }
.stop-btn { color: var(--cinnabar); border-color: var(--cinnabar); background: var(--cinnabar-soft); }
.stop-btn:hover { color: var(--cinnabar-2); border-color: var(--cinnabar-2); background: var(--cinnabar-soft); }

.disclaimer { max-width: 860px; margin: 8px auto 0; text-align: center; font-size: 9.5px; color: var(--ink-4); }
.disclaimer .mono { color: var(--ink-3); }

@media (max-width: 720px) {
  .composer-wrap { padding: 6px 12px 12px; }
  .kbd-hint, .scope-hint { display: none; }
}
</style>
