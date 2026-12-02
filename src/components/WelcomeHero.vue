<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { PRESETS } from '@/mock/presets'
import { useWorkspace } from '@/store/workspace'

const emit = defineEmits<{ pick: [query: string] }>()
const { state, toast } = useWorkspace()
const cards = PRESETS.slice(0, 4)

function pick(query: string): void {
  if (state.isGenerating) {
    toast('正在生成中，请稍候', 'warn')
    return
  }
  // 只向上抛出，由 ChatStage 统一发起提问，避免重复发送两次
  emit('pick', query)
}
</script>

<template>
  <div class="hero fade-up">
    <div class="watermark serif" aria-hidden="true">漢</div>

    <div class="eyebrow">SAN GUO · RETRIEVAL AUGMENTED GENERATION</div>
    <h1 class="title serif">
      <span class="l1">话说天下大势</span>
      <span class="l2">问策于<span>三国</span></span>
    </h1>
    <p class="desc">
      以《三国演义》全本 120 回为知识库，原文检索、重排、引用，答案用现代白话讲明白。<br />
      每一句回答，都能回到原文所在的那一回。
    </p>

    <div class="cards">
      <button v-for="(c, i) in cards" :key="c.id" class="card glass" :style="{ animationDelay: `${i * 70 + 120}ms` }" @click="pick(c.query)">
        <span class="card-icon"><AppIcon :name="c.icon" :size="17" /></span>
        <span class="card-body">
          <b>{{ c.label }}</b>
          <small>{{ c.hint }}</small>
        </span>
        <AppIcon name="arrow-right" :size="15" class="card-arrow" />
        <span class="card-num mono">0{{ i + 1 }}</span>
      </button>
    </div>

    <div class="capabilities">
      <span><AppIcon name="layers" :size="13" /> 混合检索 · 语义 + 关键词</span>
      <i></i>
      <span><AppIcon name="quote" :size="13" /> 引用角标 · 一键溯源</span>
      <i></i>
      <span><AppIcon name="sliders" :size="13" /> 参数可调 · 链路可视</span>
    </div>
  </div>
</template>

<style scoped>
/* flex: none 保证内容超过可视高度时不被压缩，滚动条能正常出现 */
.hero { position: relative; max-width: 760px; margin: auto; flex: none; padding: 30px 28px 40px; }
.watermark {
  position: absolute; right: -40px; top: -40px;
  font-size: 280px; line-height: 1;
  color: var(--cinnabar); opacity: .045;
  pointer-events: none; user-select: none;
  transform: rotate(-8deg);
}
.eyebrow { color: var(--gold); letter-spacing: .28em; font-size: 10px; text-shadow: 0 1px 8px rgba(0,0,0,.35); }
.title { margin-top: 18px; font-size: clamp(34px, 4.4vw, 54px); line-height: 1.3; font-weight: 600; letter-spacing: .06em; text-shadow: 0 2px 14px rgba(0,0,0,.4); }
.title span { display: block; }
.title .l1 {
  background: linear-gradient(100deg, var(--ink) 8%, var(--gold-2) 55%, var(--ink) 96%);
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent;
  font-size: .56em; letter-spacing: .24em; color: var(--ink-2); margin-bottom: 10px;
  filter: drop-shadow(0 1px 6px rgba(0,0,0,.35));
}
.title .l2 span { display: inline; color: var(--cinnabar); }
.desc { margin-top: 16px; color: var(--ink-2); font-size: 13px; line-height: 1.9; text-shadow: 0 1px 10px rgba(0,0,0,.35); }

.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; margin-top: 34px; }
.card {
  position: relative;
  display: flex; align-items: center; gap: 12px;
  padding: 14px 14px;
  border-radius: var(--r-md);
  text-align: left;
  overflow: hidden;
  animation: fadeUp .55s var(--ease-out) both;
  transition: transform var(--dur) var(--ease), border-color var(--dur), box-shadow var(--dur), background var(--dur);
}
.card::before {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(110deg, transparent 30%, var(--gold-soft) 50%, transparent 70%);
  transform: translateX(-120%);
  transition: transform .7s var(--ease);
}
.card:hover { transform: translateY(-3px); border-color: var(--gold); box-shadow: 0 14px 34px rgba(0, 0, 0, .22); }
.card:hover::before { transform: translateX(120%); }
.card-icon {
  width: 34px; height: 34px; flex: none;
  display: grid; place-items: center;
  border-radius: 9px;
  background: var(--gold-soft); color: var(--gold);
  border: 1px solid var(--line-2);
}
.card-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; position: relative; }
.card-body b { font-size: 13px; font-weight: 600; }
.card-body small { font-size: 10px; color: var(--ink-3); }
.card-arrow { color: var(--ink-4); transition: transform var(--dur) var(--ease), color var(--dur); position: relative; }
.card:hover .card-arrow { transform: translateX(3px); color: var(--gold); }
.card-num { position: absolute; right: 10px; top: 4px; font-size: 9px; color: var(--ink-4); opacity: .5; }

.capabilities {
  display: flex; align-items: center; justify-content: center; flex-wrap: wrap;
  gap: 14px; margin-top: 30px;
  font-size: 10.5px; color: var(--ink-3);
}
.capabilities span { display: inline-flex; align-items: center; gap: 6px; }
.capabilities span :deep(svg) { color: var(--gold); }
.capabilities i { width: 3px; height: 3px; border-radius: 50%; background: var(--line-3); }

@media (max-width: 620px) {
  .hero { padding: 22px 12px 30px; }
  .cards { grid-template-columns: 1fr; }
  .watermark { font-size: 180px; right: -20px; }
  .capabilities i { display: none; }
}
</style>
