<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { useWorkspace } from '@/store/workspace'

const { state } = useWorkspace()
const ICONS = { info: 'info', success: 'check', warn: 'alert' } as const
</script>

<template>
  <div class="toasts" aria-live="polite" aria-atomic="false">
    <div v-for="t in state.toasts" :key="t.id" class="toast scale-in" :class="t.tone">
      <AppIcon :name="ICONS[t.tone]" :size="14" />
      <span>{{ t.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed; right: 20px; bottom: 20px;
  z-index: 95;
  display: flex; flex-direction: column; gap: 8px;
  pointer-events: none;
}
.toast {
  display: flex; align-items: center; gap: 9px;
  min-width: 200px; max-width: 340px;
  padding: 10px 13px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: var(--glass-strong);
  box-shadow: var(--shadow-lg);
  font-size: 11.5px; color: var(--ink);
}
.toast.info :deep(svg) { color: var(--gold); }
.toast.success :deep(svg) { color: var(--jade); }
.toast.warn :deep(svg) { color: var(--cinnabar); }
@media (max-width: 620px) { .toasts { right: 12px; left: 12px; bottom: 12px; } .toast { max-width: none; } }
</style>
