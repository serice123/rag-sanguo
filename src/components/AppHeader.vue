<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { CORPUS_META } from '@/mock/corpus'
import { useWorkspace } from '@/store/workspace'

const { state, chunkCount, toggleTheme } = useWorkspace()
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const shortcut = computed(() => (isMac ? '⌘ K' : 'Ctrl K'))
</script>

<template>
  <header class="hdr">
    <div class="left">
      <button class="icon-btn menu-only" aria-label="切换侧边栏" @click="state.leftOpen = !state.leftOpen">
        <AppIcon name="menu" :size="18" />
      </button>

      <div class="brand">
        <div class="seal" aria-hidden="true"><span class="serif">三国</span></div>
        <div class="brand-text">
          <div class="brand-title serif">三国<span class="dot">·</span>问策</div>
          <div class="brand-sub">RAG WORKBENCH <i></i> 三国演义知识库</div>
        </div>
      </div>
    </div>

    <div class="center">
      <div class="status-pill glass" role="status">
        <span class="status-dot" :class="{ 'is-busy': state.isGenerating }"></span>
        <span>{{ state.isGenerating ? '检索生成中' : '索引就绪' }}</span>
        <span class="sep"></span>
        <span class="num">{{ CORPUS_META.chapters }}</span> 回
        <span class="sep"></span>
        <span class="num">{{ chunkCount.toLocaleString('zh-CN') }}</span> 分块
        <span class="sep"></span>
        <span class="num">{{ CORPUS_META.dimensions }}</span> 维
      </div>
    </div>

    <div class="right">
      <button class="icon-btn" :class="{ 'is-active': state.conceptsOpen }" aria-label="RAG 概念说明" title="RAG 概念说明：文档知识点与项目实现对照" @click="state.conceptsOpen = !state.conceptsOpen">
        <AppIcon name="book" :size="18" />
      </button>
      <button class="icon-btn" :class="{ 'is-active': state.flowOpen }" aria-label="流程演示" title="流程演示：RAG 全链路" @click="state.flowOpen = !state.flowOpen">
        <AppIcon name="branch" :size="18" />
      </button>
      <button class="cmd-trigger glass" aria-label="打开命令面板" @click="state.commandOpen = true">
        <AppIcon name="search" :size="14" />
        <span>搜索或提问</span>
        <span class="kbd">{{ shortcut }}</span>
      </button>
      <button class="icon-btn" aria-label="检索参数" title="检索参数" @click="state.settingsOpen = true">
        <AppIcon name="sliders" :size="18" />
      </button>
      <button class="icon-btn" :aria-label="state.theme === 'ink' ? '切换宣纸浅色' : '切换墨韵深色'" title="切换主题" @click="toggleTheme">
        <AppIcon :name="state.theme === 'ink' ? 'sun' : 'moon'" :size="18" />
      </button>
      <button
        class="icon-btn"
        :class="{ 'is-active': state.rightOpen }"
        aria-label="切换检索观测面板"
        title="检索观测"
        @click="state.rightOpen = !state.rightOpen"
      >
        <AppIcon name="panel-right" :size="18" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.hdr {
  height: 62px;
  display: grid;
  grid-template-columns: minmax(240px, 1fr) auto minmax(240px, 1fr);
  align-items: center;
  gap: 16px;
  padding: 0 18px;
  border-bottom: 1px solid var(--line);
  background: var(--glass-strong);
  position: relative;
  z-index: 30;
}
.left, .right { display: flex; align-items: center; gap: 10px; }
.right { justify-content: flex-end; }
.center { display: flex; justify-content: center; }

.brand { display: flex; align-items: center; gap: 11px; margin-left: 4px; }
.seal {
  width: 34px; height: 34px;
  display: grid; place-items: center;
  border-radius: 8px;
  background: linear-gradient(145deg, var(--cinnabar), color-mix(in srgb, var(--cinnabar) 70%, #5d1d17));
  color: #fff3e2;
  box-shadow: 0 6px 18px var(--cinnabar-soft), inset 0 0 0 1px rgba(255, 255, 255, .22);
  transform: rotate(-3deg);
  transition: transform .5s var(--ease);
}
.brand:hover .seal { transform: rotate(0deg) scale(1.05); }
.seal span { font-size: 21px; line-height: 1; font-weight: 600; }
.brand-title { font-size: 18px; font-weight: 600; letter-spacing: .12em; line-height: 1.2; }
.brand-title .dot { color: var(--cinnabar); margin: 0 1px; }
.brand-sub {
  display: flex; align-items: center; gap: 7px;
  font-size: 9.5px; letter-spacing: .14em;
  color: var(--ink-3); margin-top: 3px;
}
.brand-sub i { width: 10px; height: 1px; background: var(--line-3); display: block; }

.status-pill {
  display: flex; align-items: center; gap: 9px;
  height: 30px; padding: 0 13px;
  border-radius: 999px;
  font-size: 11px; color: var(--ink-2);
  white-space: nowrap;
}
.status-pill .num { color: var(--ink); font-size: 11px; }
.sep { width: 1px; height: 11px; background: var(--line-2); }

.cmd-trigger {
  display: flex; align-items: center; gap: 9px;
  height: 32px; min-width: 188px;
  padding: 0 8px 0 12px;
  border-radius: 9px;
  color: var(--ink-3);
  font-size: 11.5px;
  transition: all var(--dur) var(--ease);
}
.cmd-trigger span:nth-child(2) { flex: 1; text-align: left; }
.cmd-trigger:hover { color: var(--ink); border-color: var(--line-3); }
.menu-only { display: none; }

@media (max-width: 1180px) {
  .hdr { grid-template-columns: 1fr auto; }
  .center { display: none; }
}
@media (max-width: 900px) {
  .menu-only { display: inline-grid; }
  .cmd-trigger { min-width: 0; width: 34px; padding: 0; justify-content: center; }
  .cmd-trigger span { display: none; }
  .brand-sub { display: none; }
}
@media (max-width: 560px) {
  .hdr { padding: 0 10px; gap: 6px; }
  .brand-title { font-size: 16px; }
}
</style>
