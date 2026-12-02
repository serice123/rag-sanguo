<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { PRESETS } from '@/mock/presets'
import { useWorkspace } from '@/store/workspace'

interface Item {
  id: string
  group: string
  label: string
  hint?: string
  icon: string
  run: () => void
}

const { state, newSession, switchSession, clearSession, toggleTheme, ask, toast } = useWorkspace()
const query = ref('')
const active = ref(0)
const input = ref<HTMLInputElement | null>(null)

const all = computed<Item[]>(() => [
  { id: 'act-new', group: '快捷操作', label: '新建提问', hint: '新建会话', icon: 'plus', run: () => newSession() },
  {
    id: 'act-theme', group: '快捷操作',
    label: state.theme === 'ink' ? '切换为宣纸浅色' : '切换为墨韵深色',
    hint: '主题', icon: state.theme === 'ink' ? 'sun' : 'moon', run: () => toggleTheme(),
  },
  { id: 'act-params', group: '快捷操作', label: '打开检索参数', hint: 'TopK / α / 阈值', icon: 'sliders', run: () => { state.settingsOpen = true } },
  { id: 'act-inspect', group: '快捷操作', label: '打开检索观测', hint: '查看链路', icon: 'branch', run: () => { state.rightOpen = true } },
  { id: 'act-clear', group: '快捷操作', label: '清空当前会话', hint: '不可撤销', icon: 'trash', run: () => clearSession() },
  ...PRESETS.map((p) => ({
    id: p.id, group: '灵感提问', label: p.label, hint: p.hint, icon: p.icon,
    run: () => {
      if (state.isGenerating) { toast('正在生成中，请稍候', 'warn'); return }
      void ask(p.query)
    },
  })),
  ...state.sessions.map((s) => ({
    id: `s-${s.id}`, group: '会话', label: s.title, hint: '切换会话', icon: 'scroll',
    run: () => switchSession(s.id),
  })),
])

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return all.value.slice(0, 10)
  return all.value.filter((i) => `${i.label}${i.hint ?? ''}${i.group}`.toLowerCase().includes(q)).slice(0, 12)
})

const groups = computed(() => {
  const map = new Map<string, Array<{ item: Item; index: number }>>()
  filtered.value.forEach((item, index) => {
    const list = map.get(item.group) ?? []
    list.push({ item, index })
    map.set(item.group, list)
  })
  return [...map.entries()]
})

watch(
  () => state.commandOpen,
  async (open) => {
    if (open) {
      query.value = ''
      active.value = 0
      await nextTick()
      input.value?.focus()
    }
  },
)

watch(filtered, () => { active.value = 0 })

function move(delta: number): void {
  const n = filtered.value.length
  if (!n) return
  active.value = (active.value + delta + n) % n
}

function exec(index: number): void {
  const item = filtered.value[index]
  if (!item) return
  state.commandOpen = false
  item.run()
}
</script>

<template>
  <Transition name="palette">
    <div v-if="state.commandOpen" class="layer">
      <div class="veil" @click="state.commandOpen = false"></div>
      <div class="palette scale-in" role="dialog" aria-modal="true" aria-label="命令面板">
        <div class="search-row">
          <AppIcon name="search" :size="18" class="gold" />
          <input
            ref="input"
            v-model="query"
            type="text"
            placeholder="搜索提问、会话或快捷操作…"
            aria-label="搜索命令"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.enter.prevent="exec(active)"
            @keydown.esc="state.commandOpen = false"
          />
          <span class="kbd">ESC</span>
        </div>

        <div class="results">
          <template v-for="[group, items] in groups" :key="group">
            <div class="group-label eyebrow">{{ group }}</div>
            <button
              v-for="row in items"
              :key="row.item.id"
              class="result"
              :class="{ active: row.index === active }"
              @mouseenter="active = row.index"
              @click="exec(row.index)"
            >
              <span class="r-icon"><AppIcon :name="row.item.icon" :size="14" /></span>
              <span class="r-label">{{ row.item.label }}</span>
              <span class="r-hint dim">{{ row.item.hint }}</span>
              <AppIcon v-if="row.index === active" name="arrow-right" :size="13" class="r-arrow" />
            </button>
          </template>
          <div v-if="!filtered.length" class="no-result">没有匹配的命令，试试「结义」或「参数」</div>
        </div>

        <div class="palette-foot">
          <span><span class="kbd">↑</span><span class="kbd">↓</span> 选择</span>
          <span><span class="kbd">Enter</span> 执行</span>
          <span class="dim">三国 · 问策 Command Palette</span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.layer { position: fixed; inset: 0; z-index: 80; }
.veil { position: absolute; inset: 0; background: var(--backdrop-tint); animation: fadeIn .2s both; }
.palette {
  position: absolute; left: 50%; top: 13%;
  transform: translateX(-50%);
  width: min(580px, calc(100vw - 32px));
  max-height: 70vh;
  display: flex; flex-direction: column;
  border-radius: var(--r-lg);
  border: 1px solid var(--line-3);
  background: var(--glass-strong);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.search-row { flex: none; display: flex; align-items: center; gap: 11px; padding: 14px 16px; border-bottom: 1px solid var(--line); }
.search-row input { flex: 1; border: 0; outline: 0; background: transparent; font-size: 14.5px; color: var(--ink); }
.search-row input::placeholder { color: var(--ink-4); }
.gold { color: var(--gold); }

.results { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; }
.group-label { padding: 10px 10px 6px; font-size: 9px; }
.result {
  width: 100%; height: 38px;
  display: flex; align-items: center; gap: 10px;
  padding: 0 10px; border-radius: 9px;
  color: var(--ink-2); text-align: left;
  transition: all .16s var(--ease);
}
.result.active { background: var(--gold-soft); color: var(--ink); }
.r-icon { width: 24px; height: 24px; display: grid; place-items: center; border-radius: 6px; background: var(--glass); border: 1px solid var(--line); color: var(--gold); flex: none; }
.r-label { font-size: 12.5px; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r-hint { font-size: 10px; }
.r-arrow { color: var(--gold); }
.no-result { padding: 28px 12px; text-align: center; font-size: 11.5px; color: var(--ink-4); }

.palette-foot { flex: none; display: flex; align-items: center; gap: 14px; padding: 9px 14px; border-top: 1px solid var(--line); font-size: 10px; color: var(--ink-3); }
.palette-foot span { display: inline-flex; align-items: center; gap: 4px; }
.palette-foot .dim { margin-left: auto; font-size: 9.5px; }

.palette-enter-active, .palette-leave-active { transition: opacity .22s var(--ease); }
.palette-enter-from, .palette-leave-to { opacity: 0; pointer-events: none; }
.palette-enter-active .veil, .palette-leave-active .veil, .palette-enter-active .palette, .palette-leave-active .palette { pointer-events: none; }
</style>
