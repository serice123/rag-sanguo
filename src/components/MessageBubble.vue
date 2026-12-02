<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { getChunkById } from '@/mock/corpus'
import { useWorkspace } from '@/store/workspace'
import type { Message } from '@/types'

const props = defineProps<{ message: Message; isLast: boolean }>()
const emit = defineEmits<{ pick: [query: string] }>()
const { state, openCitation, copyText, regenerate, setFeedback, viewMessage, toast } = useWorkspace()

interface Part { t: 'text' | 'cite'; v: string }

/** 把答案文本切成段落与引用角标，避免使用 v-html（内容可控但仍保持零注入风险） */
const paragraphs = computed<Part[][]>(() =>
  props.message.content
    .split('\n\n')
    .filter((p) => p.length > 0)
    .map((p) => {
      const parts: Part[] = []
      const re = /\[(\d+)\]/g
      let last = 0
      let m: RegExpExecArray | null
      while ((m = re.exec(p)) !== null) {
        if (m.index > last) parts.push({ t: 'text', v: p.slice(last, m.index) })
        parts.push({ t: 'cite', v: m[1] })
        last = m.index + m[0].length
      }
      if (last < p.length) parts.push({ t: 'text', v: p.slice(last) })
      return parts
    }),
)

const passedCount = computed(() => props.message.chunks.filter((c) => c.passed).length)
const hasAnswer = computed(() => props.message.content.length > 0)
const stageText = computed(() => {
  const step = state.activeTrace[Math.max(0, state.traceProgress - 1)]
  return step ? `${step.label} · ${step.detail}` : '正在理解问题'
})

function findChunk(n: number) {
  const id = props.message.citations[n - 1]
  return id ? props.message.chunks.find((c) => c.id === id) ?? getChunkById(id) : undefined
}

function citeTitle(n: number): string {
  const chunk = findChunk(n)
  return chunk ? `${chunk.chapter}《${chunk.chapterTitle}》` : '查看原文片段'
}

function onCite(n: number): void {
  openCitation(n, props.message.citations, props.message.chunks)
}

function onFollowup(query: string): void {
  if (state.isGenerating) {
    toast('正在生成中，请稍候', 'warn')
    return
  }
  emit('pick', query)
}

const time = computed(() =>
  new Date(props.message.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
)
</script>

<template>
  <article class="msg" :class="message.role === 'user' ? 'is-user' : 'is-ai'">
    <!-- 用户消息 -->
    <div v-if="message.role === 'user'" class="user-row">
      <div class="user-bubble">
        <span class="user-text serif">{{ message.content }}</span>
      </div>
      <div class="user-avatar serif" aria-hidden="true">问</div>
    </div>

    <!-- 助手消息 -->
    <div v-else class="ai-row">
      <div class="ai-avatar serif" aria-hidden="true">法</div>
      <div class="ai-body">
        <div class="ai-head">
          <span class="ai-name serif">问策 · RAG</span>
          <span class="model-tag mono">{{ state.params.model }}</span>
          <span class="dim time mono">{{ time }}</span>
        </div>

        <div class="answer-card glass">
          <!-- 检索中：骨架 + 当前阶段 -->
          <div v-if="message.status === 'pending'" class="thinking">
            <div class="thinking-head">
              <span class="status-dot is-busy"></span>
              <span class="thinking-stage">{{ stageText }}</span>
            </div>
            <div class="skeleton-lines">
              <i class="shimmer" style="width: 92%"></i>
              <i class="shimmer" style="width: 76%; animation-delay: .15s"></i>
              <i class="shimmer" style="width: 84%; animation-delay: .3s"></i>
            </div>
          </div>

          <!-- 流式 / 完成答案 -->
          <div v-else class="answer-body" :class="{ 'answer-error': message.status === 'stopped' && !message.content }">
            <p v-for="(para, pi) in paragraphs" :key="pi" class="para">
              <template v-for="(part, i) in para" :key="i">
                <span v-if="part.t === 'text'">{{ part.v }}</span>
                <button
                  v-else
                  class="cite"
                  :title="citeTitle(Number(part.v))"
                  :aria-label="`查看引用 ${part.v}：${citeTitle(Number(part.v))}`"
                  @click="onCite(Number(part.v))"
                >{{ part.v }}</button>
              </template>
            </p>
            <span v-if="message.status === 'streaming'" class="caret" aria-label="正在生成"></span>
            <span v-if="message.status === 'stopped'" class="stopped-note">· 已停止生成</span>
          </div>

          <!-- 指标条 -->
          <div v-if="hasAnswer && message.status !== 'pending'" class="metrics">
            <span><AppIcon name="clock" :size="12" /> <b class="num">{{ message.metrics.latency }}</b> ms</span>
            <span><AppIcon name="cpu" :size="12" /> <b class="num">{{ message.metrics.tokens }}</b> tokens</span>
            <span><AppIcon name="layers" :size="12" /> <b class="num">{{ passedCount }}</b> 片段注入</span>
            <span><AppIcon name="target" :size="12" /> 置信度 <b class="num">{{ (message.metrics.confidence * 100).toFixed(0) }}%</b></span>
          </div>

          <!-- 操作栏 -->
          <div v-if="message.status === 'done' || message.status === 'stopped'" class="actions">
            <div class="left-actions">
              <button class="mini-btn" title="复制答案" @click="copyText(message.content)"><AppIcon name="copy" :size="13" /> 复制</button>
              <button v-if="isLast" class="mini-btn" title="重新生成" @click="regenerate"><AppIcon name="refresh" :size="13" /> 重新生成</button>
              <button class="mini-btn" title="查看该轮检索快照" @click="viewMessage(message)"><AppIcon name="branch" :size="13" /> 检索过程</button>
            </div>
            <div class="right-actions">
              <button class="icon-btn" :class="{ 'is-active': message.feedback === 'up' }" aria-label="有帮助" @click="setFeedback(message, 'up')"><AppIcon name="thumb-up" :size="14" /></button>
              <button class="icon-btn" :class="{ 'is-active': message.feedback === 'down' }" aria-label="没帮助" @click="setFeedback(message, 'down')"><AppIcon name="thumb-down" :size="14" /></button>
            </div>
          </div>
        </div>

        <!-- 追问建议 -->
        <div v-if="message.status === 'done' && message.followups.length" class="followups">
          <span class="eyebrow">继续追问</span>
          <button v-for="f in message.followups.slice(0, 3)" :key="f" class="chip" @click="onFollowup(f)">
            <AppIcon name="sparkles" :size="11" /> {{ f }}
          </button>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.msg { width: 100%; max-width: none; margin: 0 0 26px; animation: fadeUp .4s var(--ease-out) both; }

/* 用户 */
.user-row { display: flex; align-items: flex-start; justify-content: flex-end; gap: 11px; }
.user-bubble {
  max-width: 74%;
  padding: 11px 15px;
  border-radius: 14px 4px 14px 14px;
  background: linear-gradient(135deg, var(--cinnabar-soft), var(--glass));
  border: 1px solid var(--line-2);
  border-right: 2px solid var(--cinnabar);
}
.user-text { font-size: 14.5px; line-height: 1.75; white-space: pre-wrap; }
.user-avatar {
  width: 30px; height: 30px; flex: none;
  display: grid; place-items: center;
  border-radius: 8px;
  background: var(--surface-2); border: 1px solid var(--line-2);
  color: var(--ink-2); font-size: 15px;
}

/* 助手 */
.ai-row { display: flex; align-items: flex-start; gap: 12px; }
.ai-avatar {
  width: 30px; height: 30px; flex: none;
  display: grid; place-items: center;
  border-radius: 8px;
  background: linear-gradient(145deg, var(--cinnabar), color-mix(in srgb, var(--cinnabar) 65%, #4f1712));
  color: #fff2e2; font-size: 16px;
  box-shadow: 0 5px 16px var(--cinnabar-soft);
}
.ai-body { flex: 1; min-width: 0; }
.ai-head { display: flex; align-items: center; gap: 9px; margin: 1px 0 9px; }
.ai-name { font-size: 13px; font-weight: 600; letter-spacing: .06em; }
.model-tag {
  font-size: 9.5px; color: var(--gold);
  padding: 1px 6px; border-radius: 4px;
  border: 1px solid var(--line-2); background: var(--gold-soft);
}
.time { font-size: 9.5px; margin-left: auto; }

.answer-card { border-radius: 4px var(--r-md) var(--r-md) var(--r-md); padding: 15px 17px 10px; }
.answer-body { font-size: 13.5px; line-height: 1.95; color: var(--ink); }
.answer-error { color: var(--cinnabar-2); }
.para { white-space: pre-line; margin-bottom: 12px; }
.para:last-of-type { margin-bottom: 2px; }

.cite {
  display: inline-grid; place-items: center;
  min-width: 16px; height: 16px;
  margin: 0 2px; padding: 0 3px;
  vertical-align: .1em;
  border-radius: 4px;
  background: var(--gold-soft);
  border: 1px solid var(--line-3);
  color: var(--gold);
  font: 10px var(--font-mono);
  transition: all var(--dur) var(--ease);
}
.cite:hover { background: var(--gold); color: var(--bg); transform: translateY(-1px); }
.stopped-note { font-size: 11px; color: var(--ink-4); }

.thinking { padding: 4px 0 8px; }
.thinking-head { display: flex; align-items: center; gap: 9px; font-size: 11.5px; color: var(--ink-2); }
.skeleton-lines { margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
.skeleton-lines i { display: block; height: 9px; border-radius: 5px; }

.metrics {
  display: flex; flex-wrap: wrap; gap: 6px 16px;
  margin-top: 12px; padding-top: 10px;
  border-top: 1px solid var(--line);
  font-size: 10px; color: var(--ink-3);
}
.metrics span { display: inline-flex; align-items: center; gap: 5px; }
.metrics b { color: var(--ink-2); font-size: 10.5px; }
.metrics :deep(svg) { color: var(--gold); opacity: .8; }

.actions {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; margin-top: 8px;
}
.left-actions, .right-actions { display: flex; align-items: center; gap: 3px; }
.mini-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 26px; padding: 0 8px;
  border-radius: 7px;
  color: var(--ink-3); font-size: 10.5px;
  transition: all var(--dur) var(--ease);
}
.mini-btn:hover { color: var(--ink); background: var(--glass-hover); }
.right-actions .icon-btn { width: 26px; height: 26px; }

.followups { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-top: 12px; }
.followups .eyebrow { margin-right: 2px; }
.followups .chip { font-size: 10.5px; }
.followups .chip :deep(svg) { color: var(--gold); }

@media (max-width: 620px) {
  .msg { margin-bottom: 20px; }
  .user-bubble { max-width: 88%; }
  .answer-card { padding: 13px 12px 8px; }
  .metrics { gap: 5px 10px; }
  .kbd-hint { display: none; }
}
</style>
