<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppHeader from './components/AppHeader.vue'
import SideBar from './components/SideBar.vue'
import ChatStage from './components/ChatStage.vue'
import InspectPanel from './components/InspectPanel.vue'
import SourceDrawer from './components/SourceDrawer.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import CommandPalette from './components/CommandPalette.vue'
import ToastHost from './components/ToastHost.vue'
import FlowGuide from './components/FlowGuide.vue'
import ConceptsModal from './components/ConceptsModal.vue'
import { useWorkspace } from '@/store/workspace'

const { state, newSession, closeSource, activeSession, cycleWallpaper, wallpaperUrl } = useWorkspace()

const activeWallpaper = computed(() => wallpaperUrl(activeSession().wallpaper))

function onWallpaper(): void {
  cycleWallpaper()
}

const isNarrow = ref(false) // <=1180：右栏改抽屉
const isSmall = ref(false)  // <=900：左栏改抽屉

function syncBreakpoints(initial = false): void {
  const narrow = window.innerWidth <= 1180
  const small = window.innerWidth <= 900
  if (initial || narrow !== isNarrow.value) {
    isNarrow.value = narrow
    state.rightOpen = !narrow
  }
  if (initial || small !== isSmall.value) {
    isSmall.value = small
    state.leftOpen = !small
  }
}

function onKeydown(event: KeyboardEvent): void {
  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (mod && key === 'k') {
    event.preventDefault()
    state.commandOpen = !state.commandOpen
    return
  }
  if (mod && key === 'n') {
    event.preventDefault()
    newSession()
    return
  }
  if (event.key === 'Escape') {
    if (state.commandOpen) state.commandOpen = false
    else if (state.conceptsOpen) state.conceptsOpen = false
    else if (state.flowOpen) state.flowOpen = false
    else if (state.settingsOpen) state.settingsOpen = false
    else if (state.sourceChunk) closeSource()
    else if (isNarrow.value && state.rightOpen) state.rightOpen = false
    else if (isSmall.value && state.leftOpen) state.leftOpen = false
  }
}

function closePanels(): void {
  if (isNarrow.value) state.rightOpen = false
  if (isSmall.value) state.leftOpen = false
}

function onResize(): void {
  syncBreakpoints()
}

onMounted(() => {
  syncBreakpoints(true)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="app-root">
    <div class="app-backdrop" :class="{ 'has-wallpaper': !!activeWallpaper }" aria-hidden="true">
    </div>

    <button v-if="activeWallpaper" class="wallpaper-switch" type="button" title="换个壁纸" @click="onWallpaper">换壁纸</button>

    <div class="shell">
      <AppHeader />
      <div
        class="workspace"
        :class="{ 'no-left': !state.leftOpen && !isSmall, 'no-right': !state.rightOpen && !isNarrow }"
      >
        <SideBar v-if="state.leftOpen || isSmall" />
        <ChatStage />
        <InspectPanel v-if="state.rightOpen || isNarrow" />
      </div>

      <div
        v-if="(isSmall && state.leftOpen) || (isNarrow && state.rightOpen)"
        class="mobile-veil"
        @click="closePanels"
      ></div>
    </div>

    <SourceDrawer />
    <SettingsPanel />
    <CommandPalette />
    <FlowGuide />
    <ConceptsModal />
    <ToastHost />
  </div>
</template>

<style scoped>
.app-root { height: 100%; position: relative; }
.shell { position: relative; z-index: 1; height: 100%; display: flex; flex-direction: column; }
.workspace {
  flex: 1; min-height: 0;
  display: grid;
  grid-template-columns: 268px minmax(0, 1fr) 358px;
  grid-template-rows: minmax(0, 1fr);
}
.workspace.no-left { grid-template-columns: minmax(0, 1fr) 358px; }
.workspace.no-right { grid-template-columns: 268px minmax(0, 1fr); }
.workspace.no-left.no-right { grid-template-columns: minmax(0, 1fr); }

.mobile-veil {
  position: fixed; inset: 62px 0 0;
  z-index: 40;
  background: var(--backdrop-tint);
  backdrop-filter: blur(2px);
  animation: fadeIn .25s both;
}
@media (min-width: 901px) {
  .mobile-veil { left: 268px; }
}

@media (max-width: 1180px) {
  .workspace,
  .workspace.no-right { grid-template-columns: 268px minmax(0, 1fr); }
  .workspace.no-left,
  .workspace.no-left.no-right { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 900px) {
  .workspace,
  .workspace.no-left,
  .workspace.no-right,
  .workspace.no-left.no-right { grid-template-columns: minmax(0, 1fr); }
}
</style>
