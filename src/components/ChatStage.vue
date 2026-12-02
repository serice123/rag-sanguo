<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import WelcomeHero from './WelcomeHero.vue'
import MessageBubble from './MessageBubble.vue'
import Composer from './Composer.vue'
import { useWorkspace } from '@/store/workspace'

const { state, activeSession, ask, clearSession, wallpaperUrl } = useWorkspace()
const session = computed(() => activeSession())
const messages = computed(() => session.value.messages)
const activeWallpaper = computed(() => wallpaperUrl(session.value.wallpaper))

const rounds = computed(() => messages.value.filter((m) => m.role === 'user').length)
const scroller = ref<HTMLElement | null>(null)
const showJump = ref(false)

/** 用户主动上滚后暂停强制跟随，避免流式输出不断把视图拽回底部 */
let stickToBottom = true

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 90
}

function scrollToBottom(smooth = false): void {
  void nextTick(() => {
    const el = scroller.value
    if (!el) return
    if (!messages.value.length) {
      el.scrollTop = 0
      return
    }
    if (smooth) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    else el.scrollTop = el.scrollHeight
  })
}

function onScroll(): void {
  const el = scroller.value
  if (!el) return
  stickToBottom = isNearBottom(el)
  showJump.value = !stickToBottom && messages.value.length > 0
}

function jumpToBottom(): void {
  stickToBottom = true
  showJump.value = false
  scrollToBottom(true)
}

/** 鼠标停在标题栏 / 输入区时，滚轮也能滚动对话内容 */
function onStageWheel(event: WheelEvent): void {
  const el = scroller.value
  if (!el || !event.deltaY) return
  const target = event.target as HTMLElement | null
  if (target && el.contains(target)) return
  if (target?.tagName === 'TEXTAREA' && target.scrollHeight > target.clientHeight) return
  const before = el.scrollTop
  el.scrollTop += event.deltaY
  if (el.scrollTop !== before) event.preventDefault()
}

function onFollowup(query: string): void {
  void ask(query)
}

watch(
  () => messages.value.length,
  (n, old) => {
    if (n > old && messages.value[n - 1]?.role === 'user') {
      stickToBottom = true
      showJump.value = false
    }
  },
)

watch(
  () => `${messages.value.length}|${messages.value[messages.value.length - 1]?.content.length ?? 0}`,
  () => {
    if (stickToBottom) scrollToBottom()
  },
)

watch(
  () => state.activeSessionId,
  () => {
    stickToBottom = true
    showJump.value = false
    scrollToBottom()
  },
)

scrollToBottom()
</script>

<template>
  <main class="stage" @wheel="onStageWheel">
    <div v-if="activeWallpaper" class="stage-wallpaper" aria-hidden="true">
      <img class="stage-wallpaper-img" :src="activeWallpaper" alt="" decoding="async" />
    </div>
    <div v-if="activeWallpaper" class="stage-veil"></div>
    <div class="stage-top">
      <div class="stage-meta">
        <AppIcon name="scroll" :size="15" class="gold" />
        <b class="serif">{{ session.title }}</b>
        <span class="dim">{{ messages.length }} 条消息 · {{ rounds }} 轮问答</span>
      </div>
      <div class="stage-tools">
        <button class="btn btn-ghost narrow-only" @click="state.rightOpen = !state.rightOpen">
          <AppIcon name="panel-right" :size="14" /> 检索观测
        </button>
        <button class="icon-btn" aria-label="清空当前会话" title="清空当前会话" @click="clearSession">
          <AppIcon name="trash" :size="15" />
        </button>
      </div>
    </div>

    <div class="scroll-area">
      <div ref="scroller" class="scroller" @scroll.passive="onScroll">
        <WelcomeHero v-if="!messages.length" @pick="onFollowup" />
        <div v-else class="thread">
          <MessageBubble
            v-for="(m, i) in messages"
            :key="m.id"
            :message="m"
            :is-last="i === messages.length - 1"
            @pick="onFollowup"
          />
        </div>
      </div>

      <button v-if="showJump" class="jump-bottom" title="回到最新消息" @click="jumpToBottom">
        <AppIcon name="chevron-down" :size="13" /> 回到最新
      </button>
    </div>

    <Composer />
  </main>
</template>

<style scoped>
.stage { display: flex; flex-direction: column; min-width: 0; height: 100%; position: relative; overflow: hidden; }

.stage-wallpaper {
  position: absolute; inset: 0; z-index: 0;
  opacity: .72; pointer-events: none; overflow: hidden;
  filter: saturate(.96) brightness(.88) contrast(1.02);
  animation: wallpaper-in .5s var(--ease-out);
}
.stage-wallpaper-img {
  position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: cover; object-position: center 22%;
  image-rendering: auto;
}
.stage-wallpaper::after {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(9,11,14,.18), transparent 45%, rgba(9,11,14,.28));
  pointer-events: none;
}
.stage-veil {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background: linear-gradient(180deg, rgba(9,11,14,.32), rgba(9,11,14,.42) 50%, rgba(9,11,14,.52));
}
:global(:root[data-theme='paper']) .stage-veil {
  background: linear-gradient(180deg, rgba(245,240,230,.42), rgba(245,240,230,.55) 50%, rgba(245,240,230,.65));
}
.stage > :not(.stage-wallpaper):not(.stage-veil) { position: relative; z-index: 1; }

.stage-top {
  flex: none; height: 46px;
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; padding: 0 26px;
  border-bottom: 1px solid var(--line);
  background: var(--glass-strong);
}
.stage-meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
.stage-meta b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stage-tools { display: flex; align-items: center; gap: 6px; }

.scroll-area { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.scroller { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.thread { display: flex; flex-direction: column; gap: 18px; padding: 22px 26px 12px; }
.jump-bottom {
  position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%);
  z-index: 3; display: inline-flex; align-items: center; gap: 4px;
  padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line-2);
  background: var(--glass-strong); color: var(--ink-2); font-size: 12px;
}
</style>
