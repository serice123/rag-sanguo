<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state, closeSource, copyText, toast } = useWorkspace()
const chunk = computed(() => state.sourceChunk)

interface Piece { t: 'text' | 'mark'; v: string }
const pieces = computed<Piece[]>(() => {
  const c = chunk.value
  if (!c) return []
  if (!c.highlight) return [{ t: 'text', v: c.text }]
  const idx = c.text.indexOf(c.highlight)
  if (idx < 0) return [{ t: 'text', v: c.text }]
  return [
    { t: 'text', v: c.text.slice(0, idx) },
    { t: 'mark', v: c.highlight },
    { t: 'text', v: c.text.slice(idx + c.highlight.length) },
  ]
})

function copyAll(): void {
  if (!chunk.value) return
  copyText(`${chunk.value.chapter} ${chunk.value.chapterTitle}\n\n${chunk.value.text}`)
}

function locate(): void {
  closeSource()
  state.rightOpen = true
  toast('已在检索观测面板中定位该轮结果', 'info')
}
</script>

<template>
  <Transition name="drawer">
    <div v-if="chunk" class="layer">
      <div class="veil" @click="closeSource"></div>
      <section class="drawer slide-in-right" role="dialog" aria-modal="true" aria-label="原文溯源">
        <header class="drawer-head">
          <div class="dh-title">
            <AppIcon name="quote" :size="16" class="gold" />
            <b class="serif">原文溯源</b>
            <span class="eyebrow">SOURCE CHUNK</span>
          </div>
          <button class="icon-btn" aria-label="关闭溯源" @click="closeSource"><AppIcon name="close" :size="16" /></button>
        </header>

        <div class="drawer-scroll">
          <div class="source-meta">
            <span class="tag">{{ chunk.volume }}</span>
            <span class="mono dim">{{ chunk.id }}</span>
            <span class="mono dim">offset {{ chunk.offset }}</span>
            <span v-if="state.sourceRank" class="mono dim">rank #{{ state.sourceRank }}</span>
          </div>

          <h2 class="source-title serif">{{ chunk.chapter }}</h2>
          <div class="source-sub">{{ chunk.chapterTitle }}</div>

          <div class="tag-row">
            <span v-for="t in chunk.tags" :key="t" class="tag">{{ t }}</span>
          </div>

          <div v-if="state.sourceScore !== null" class="score-card glass">
            <div><span class="dim">重排得分</span><b class="num">{{ (state.sourceScore * 100).toFixed(1) }}</b></div>
            <i></i>
            <div><span class="dim">tokens</span><b class="num">{{ chunk.tokens.toLocaleString('zh-CN') }}</b></div>
            <i></i>
            <div><span class="dim">状态</span><b>{{ state.sourceRank ? `引用 #${state.sourceRank}` : '原文片段' }}</b></div>
          </div>

          <template v-if="chunk.highlight">
            <div class="quote-label"><AppIcon name="sparkles" :size="12" /> 命中关键句</div>
            <blockquote class="key-quote serif">「{{ chunk.highlight }}」</blockquote>
          </template>

          <div class="quote-label"><AppIcon name="scroll" :size="12" /> 原文节录</div>
          <div class="source-text serif">
            <template v-for="(p, i) in pieces" :key="i">
              <span v-if="p.t === 'text'">{{ p.v }}</span>
              <mark v-else>{{ p.v }}</mark>
            </template>
          </div>

          <template v-if="chunk.parentText">
            <div class="quote-label"><AppIcon name="layers" :size="12" /> 命中子块所属父块（供生成上下文）</div>
            <div class="source-text serif parent-text">{{ chunk.parentText }}</div>
          </template>

          <p class="source-note">
            文本摘自工作区 <span class="mono">三国演义.txt</span>，保留原文以便溯源；答案正文已转成现代白话。节录末尾可能截断于句中。{{ chunk.parentText ? '生成时实际使用的是上方完整父块，角标仍指向命中子块。' : '' }}
          </p>
        </div>

        <footer class="drawer-foot">
          <button class="btn" @click="copyAll"><AppIcon name="copy" :size="14" /> 复制原文</button>
          <button class="btn" @click="locate"><AppIcon name="panel-right" :size="14" /> 在观测面板定位</button>
          <span class="spacer"></span>
          <button class="btn btn-ghost" @click="closeSource">关闭</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.layer { position: fixed; inset: 0; z-index: 70; }
.veil { position: absolute; inset: 0; background: var(--backdrop-tint); animation: fadeIn .25s both; }
.drawer {
  position: absolute; right: 0; top: 0; bottom: 0;
  width: min(470px, 100%);
  display: flex; flex-direction: column;
  background: var(--glass-strong);
  border-left: 1px solid var(--line-2);
  box-shadow: var(--shadow-lg);
}
.drawer-head {
  flex: none; height: 58px;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 16px; border-bottom: 1px solid var(--line);
}
.dh-title { display: flex; align-items: center; gap: 9px; }
.dh-title b { font-size: 16px; font-weight: 600; letter-spacing: .06em; }
.dh-title .eyebrow { font-size: 8.5px; padding: 2px 6px; border: 1px solid var(--line-2); border-radius: 4px; }
.gold { color: var(--gold); }

.drawer-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 24px 30px; }
.source-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; font-size: 10px; }
.source-title { font-size: 30px; font-weight: 600; margin-top: 18px; letter-spacing: .1em; }
.source-sub { font-size: 12px; color: var(--ink-2); margin-top: 5px; }
.tag-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }

.score-card { display: flex; align-items: center; gap: 14px; margin-top: 18px; padding: 11px 14px; border-radius: var(--r-md); }
.score-card div { display: flex; flex-direction: column; gap: 1px; }
.score-card .dim { font-size: 9.5px; }
.score-card b { font-size: 15px; font-weight: 600; }
.score-card i { width: 1px; height: 24px; background: var(--line-2); }

.quote-label {
  display: flex; align-items: center; gap: 6px;
  margin: 26px 0 10px;
  font-size: 10px; letter-spacing: .12em; color: var(--ink-3);
}
.quote-label :deep(svg) { color: var(--gold); }
.key-quote {
  margin: 0; padding: 14px 16px;
  border-left: 2px solid var(--cinnabar);
  background: var(--cinnabar-soft);
  border-radius: 0 10px 10px 0;
  font-size: 15px; line-height: 1.9; color: var(--ink);
}
.source-text {
  padding: 18px 19px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--glass);
  font-size: 15px; line-height: 2.15;
  text-indent: 2em;
  color: var(--ink-2);
}
.source-text mark {
  background: var(--gold-soft);
  color: var(--ink);
  border-bottom: 1px solid var(--gold);
  padding: 1px 2px;
  border-radius: 2px;
}
.source-note { margin-top: 12px; font-size: 10px; line-height: 1.8; color: var(--ink-4); }
.source-note .mono { color: var(--ink-3); }

.drawer-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
.spacer { flex: 1; }

.drawer-enter-active, .drawer-leave-active { transition: opacity .28s var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }

@media (max-width: 520px) {
  .drawer-scroll { padding: 16px 16px 24px; }
  .drawer-foot .btn:nth-child(2) { display: none; }
}
</style>
