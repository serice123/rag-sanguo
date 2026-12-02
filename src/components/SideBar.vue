<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { CORPUS_META } from '@/mock/corpus'
import { PRESETS } from '@/mock/presets'
import { useWorkspace } from '@/store/workspace'

const { state, chunkCount, activeSession, newSession, switchSession, deleteSession, ask, rebuildIndex, toast } = useWorkspace()

const sessions = computed(() => state.sessions)
const indexReady = computed(() => state.indexProgress >= 100)
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const newShortcut = isMac ? '⌘ N' : 'Ctrl N'
const indexLabel = computed(() => {
  if (!indexReady.value) return `重建索引 ${state.indexProgress}%`
  const ms = state.engineStats?.ms ?? 0
  return ms > 0 ? `索引就绪 · ${ms}ms` : '索引就绪'
})

function timeLabel(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function runPreset(query: string): void {
  if (state.isGenerating) {
    toast('正在生成中，请稍候', 'warn')
    return
  }
  void ask(query)
  if (window.innerWidth < 900) state.leftOpen = false
}

function removeSession(id: string): void {
  deleteSession(id)
}

function selectSession(id: string): void {
  switchSession(id)
  if (window.innerWidth < 900) state.leftOpen = false
}
</script>

<template>
  <aside class="sidebar" :class="{ 'is-open': state.leftOpen }" aria-label="会话与知识库">
    <div class="scroll">
      <button class="new-chat" @click="newSession">
        <AppIcon name="plus" :size="16" />
        <span>新建提问</span>
        <span class="kbd">{{ newShortcut }}</span>
      </button>

      <!-- 会话列表 -->
      <section class="block">
        <div class="block-head">
          <span class="eyebrow">会话</span>
          <span class="count num">{{ sessions.length }}</span>
        </div>
        <ul class="session-list">
          <li v-for="s in sessions" :key="s.id">
            <button
              class="session-item"
              :class="{ active: s.id === activeSession().id }"
              :title="s.title"
              @click="selectSession(s.id)"
            >
              <AppIcon name="scroll" :size="15" />
              <span class="s-title">{{ s.title }}</span>
              <span class="s-time">{{ timeLabel(s.createdAt) }}</span>
            </button>
            <button
              v-if="sessions.length > 1"
              class="del-btn"
              :aria-label="`删除会话 ${s.title}`"
              @click.stop="removeSession(s.id)"
            >
              <AppIcon name="trash" :size="13" />
            </button>
          </li>
        </ul>
      </section>

      <!-- 知识库 -->
      <section class="block">
        <div class="block-head">
          <span class="eyebrow">知识库</span>
          <span class="count num">1 / 1</span>
        </div>
        <div class="kb-card glass">
          <div class="kb-top">
            <div class="kb-cover serif"><span>三<br />国</span><i>演义</i></div>
            <div class="kb-meta">
              <div class="kb-name serif">《三国演义》</div>
              <div class="kb-author">明 · {{ CORPUS_META.author }} · 全本 120 回</div>
              <div class="kb-tags">
                <span class="tag">{{ CORPUS_META.chapters }} 回</span>
                <span class="tag">{{ (CORPUS_META.totalChars / 10000).toFixed(1) }} 万字</span>
              </div>
            </div>
          </div>

          <div class="kb-grid">
            <div><span class="dim">分块数</span><b class="num">{{ chunkCount.toLocaleString('zh-CN') }}</b></div>
            <div><span class="dim">向量维度</span><b class="num">{{ CORPUS_META.dimensions }}</b></div>
            <div><span class="dim">切片大小</span><b class="num">{{ state.params.chunkSize }}</b></div>
            <div><span class="dim">Embedding</span><b class="mono">bge-m3</b></div>
          </div>

          <div class="kb-index">
            <div class="kb-index-head">
              <span class="status-dot" :class="{ 'is-busy': !indexReady }"></span>
              <span>{{ indexLabel }}</span>
              <span class="dim mono">{{ indexReady ? 'READY' : 'INDEXING' }}</span>
            </div>
            <div class="bar"><i :style="{ width: `${state.indexProgress}%` }" :class="{ running: !indexReady }"></i></div>
          </div>

          <button class="rebuild" :disabled="!indexReady" @click="rebuildIndex">
            <AppIcon name="refresh" :size="13" /> 重建全量索引
          </button>
        </div>
      </section>

      <!-- 灵感提问 -->
      <section class="block presets-block">
        <div class="block-head">
          <span class="eyebrow">灵感提问</span>
          <AppIcon name="sparkles" :size="13" class="dim" />
        </div>
        <ul class="preset-list">
          <li v-for="p in PRESETS" :key="p.id">
            <button class="preset-item" :title="p.query" @click="runPreset(p.query)">
              <span class="p-icon"><AppIcon :name="p.icon" :size="14" /></span>
              <span class="p-text">
                <b>{{ p.label }}</b>
                <small>{{ p.hint }}</small>
              </span>
              <AppIcon name="arrow-right" :size="13" class="p-arrow" />
            </button>
          </li>
        </ul>
      </section>

      <div class="foot">
        <span class="status-dot"></span>
        <span>真实后端 · 混合检索 + RRF</span>
        <span class="mono">v0.2.0</span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 268px;
  min-width: 0;
  border-right: 1px solid var(--line);
  background: var(--glass-strong);
  position: relative;
  z-index: 46;
  overflow: hidden;
}
.scroll { height: 100%; overflow-y: auto; padding: 16px 12px 20px; }

.new-chat {
  width: 100%; height: 40px;
  display: flex; align-items: center; gap: 9px;
  padding: 0 12px;
  border-radius: 11px;
  border: 1px solid var(--line-2);
  background: linear-gradient(135deg, var(--cinnabar-soft), var(--gold-soft));
  color: var(--ink);
  font-size: 13px; font-weight: 600;
  transition: all var(--dur) var(--ease);
}
.new-chat span:nth-child(2) { flex: 1; text-align: left; }
.new-chat .kbd { color: var(--ink-3); }
.new-chat:hover { border-color: var(--cinnabar); transform: translateY(-1px); box-shadow: 0 8px 22px var(--cinnabar-soft); }

.block { margin-top: 22px; }
.block-head { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 9px; }
.count { font-size: 10px; color: var(--ink-4); }

.session-list li { position: relative; }
.session-item {
  width: 100%; height: 36px;
  display: flex; align-items: center; gap: 9px;
  padding: 0 9px;
  border-radius: 9px;
  color: var(--ink-2);
  font-size: 12.5px;
  border: 1px solid transparent;
  transition: all var(--dur) var(--ease);
}
.session-item:hover { background: var(--glass-hover); color: var(--ink); }
.session-item.active {
  background: var(--gold-soft);
  border-color: var(--line-2);
  color: var(--ink);
}
.session-item.active :deep(svg) { color: var(--gold); }
.s-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.s-time { font-size: 9.5px; color: var(--ink-4); flex: none; }
.del-btn {
  position: absolute; right: 6px; top: 6px;
  width: 24px; height: 24px;
  display: none; place-items: center;
  border-radius: 6px; color: var(--ink-3);
  background: var(--surface-2);
}
.session-list li:hover .del-btn { display: grid; }
.del-btn:hover { color: var(--cinnabar); }

.kb-card { border-radius: var(--r-md); padding: 12px; }
.kb-top { display: flex; gap: 11px; }
.kb-cover {
  width: 46px; height: 60px; flex: none;
  display: grid; place-items: center;
  border-radius: 3px 6px 6px 3px;
  background: linear-gradient(150deg, color-mix(in srgb, var(--cinnabar) 78%, #3d1510), #671f18);
  color: #f6e6cf;
  box-shadow: 2px 3px 10px rgba(0, 0, 0, .3), inset 3px 0 0 rgba(0, 0, 0, .18);
  text-align: center;
  position: relative;
}
.kb-cover span { font-size: 17px; line-height: 1.15; letter-spacing: .05em; }
.kb-cover i { position: absolute; right: 4px; bottom: 5px; font-size: 7px; font-style: normal; letter-spacing: .08em; opacity: .75; }
.kb-meta { min-width: 0; padding-top: 2px; }
.kb-name { font-size: 15px; font-weight: 600; }
.kb-author { font-size: 10px; color: var(--ink-3); margin-top: 3px; }
.kb-tags { display: flex; gap: 5px; margin-top: 8px; flex-wrap: wrap; }

.kb-grid {
  display: grid; grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
  margin-top: 13px; padding-top: 11px;
  border-top: 1px solid var(--line);
}
.kb-grid div { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.kb-grid span { font-size: 9.5px; }
.kb-grid b { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-grid .mono { font-size: 10.5px; }

.kb-index { margin-top: 12px; }
.kb-index-head { display: flex; align-items: center; gap: 7px; font-size: 10.5px; color: var(--ink-2); }
.kb-index-head .dim { margin-left: auto; font-size: 9px; letter-spacing: .08em; }
.bar { height: 3px; border-radius: 99px; background: var(--line); margin-top: 7px; overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--gold), var(--jade)); transition: width .2s linear; }
.bar i.running { background: linear-gradient(90deg, var(--cinnabar), var(--gold)); animation: shimmer 1.4s linear infinite; background-size: 200% 100%; }

.rebuild {
  width: 100%; height: 30px; margin-top: 11px;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  border-radius: 8px; border: 1px solid var(--line-2);
  color: var(--ink-2); font-size: 11px;
  transition: all var(--dur) var(--ease);
}
.rebuild:hover:not(:disabled) { color: var(--gold); border-color: var(--gold); background: var(--gold-soft); }
.rebuild:disabled { opacity: .45; cursor: not-allowed; }

.preset-item {
  width: 100%;
  display: flex; align-items: center; gap: 9px;
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid transparent;
  color: var(--ink-2);
  text-align: left;
  transition: all var(--dur) var(--ease);
}
.preset-item:hover { background: var(--glass-hover); border-color: var(--line); color: var(--ink); }
.p-icon {
  width: 26px; height: 26px; flex: none;
  display: grid; place-items: center;
  border-radius: 7px;
  background: var(--gold-soft); color: var(--gold);
  border: 1px solid var(--line);
}
.p-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.p-text b { font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p-text small { font-size: 9.5px; color: var(--ink-4); }
.p-arrow { color: var(--ink-4); opacity: 0; transform: translateX(-4px); transition: all var(--dur) var(--ease); }
.preset-item:hover .p-arrow { opacity: 1; transform: none; color: var(--gold); }

.foot {
  display: flex; align-items: center; gap: 7px;
  margin-top: 24px; padding: 12px 6px 0;
  border-top: 1px solid var(--line);
  font-size: 9.5px; color: var(--ink-4);
}
.foot .mono { margin-left: auto; }

@media (max-width: 900px) {
  .sidebar {
    position: fixed; left: 0; top: 62px; bottom: 0;
    width: 276px; z-index: 46;
    background: var(--glass-strong);
    box-shadow: var(--shadow-lg);
    transform: translateX(-102%);
    transition: transform .32s var(--ease);
  }
  .sidebar.is-open { transform: none; }
}
</style>
