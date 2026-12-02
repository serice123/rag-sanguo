<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { wallpaperUrl } from '@/store/workspace'

const props = defineProps<{
  spineId: string
}>()

const host = ref<HTMLDivElement | null>(null)
let destroyed = false
let resizeObserver: ResizeObserver | null = null

declare global {
  interface Window {
    Laya?: any
  }
}

let layaReady: Promise<void> | null = null

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existed = document.querySelector<HTMLScriptElement>(`script[data-laya="${src}"]`)
    if (existed) {
      resolve()
      return
    }
    const s = document.createElement('script')
    s.src = src
    s.async = false
    s.dataset.laya = src
    s.onload = () => resolve()
    s.onerror = () => reject(new Error(`load fail ${src}`))
    document.head.appendChild(s)
  })
}

function ensureLaya(): Promise<void> {
  if (window.Laya?.Templet) return Promise.resolve()
  if (!layaReady) {
    const base = `${import.meta.env.BASE_URL}vendor/laya/`
    layaReady = (async () => {
      await loadScript(`${base}laya.core.js`)
      await loadScript(`${base}laya.ani.js`)
    })()
  }
  return layaReady
}

function basePath(id: string): string {
  return wallpaperUrl(`hdyn/${id}/`).replace(/\/?$/, '/')
}

async function mount(id: string): Promise<void> {
  const el = host.value
  if (!el) return
  destroyed = false
  tearDownStage()
  await ensureLaya()
  if (destroyed || !host.value) return

  const Laya = window.Laya
  const w = Math.max(1, el.clientWidth)
  const h = Math.max(1, el.clientHeight)

  // 独立画布，避免多次 init 冲突：复用全局 stage，先清空
  if (!Laya.stage || !Laya.Render?.canvas) {
    Laya.init(w, h, Laya.WebGL)
    Laya.stage.bgColor = null
  } else {
    Laya.stage.width = w
    Laya.stage.height = h
  }

  // 把 Laya canvas 挂到本容器
  const canvas: HTMLCanvasElement = Laya.Render.canvas
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  el.replaceChildren(canvas)
  Laya.stage.destroyChildren()

  const path = basePath(id)
  const heightOffset = Math.round(h * 0.08)

  const loadSk = (file: string) =>
    new Promise<any>((resolve, reject) => {
      const templet = new Laya.Templet()
      templet.on(Laya.Event.COMPLETE, null, () => resolve(templet))
      templet.on(Laya.Event.ERROR, null, () => reject(new Error(`templet ${file}`)))
      templet.loadAni(path + file)
    })

  try {
    let beijingArm: any = null
    try {
      const bj = await loadSk('beijing.sk')
      beijingArm = bj.buildArmature(0)
      Laya.stage.addChild(beijingArm)
      beijingArm.pos(w / 2, h / 2 + heightOffset)
      beijingArm.play(0, true)
    } catch {
      beijingArm = null
    }

    const dj = await loadSk('daiji.sk')
    const daijiArm = dj.buildArmature(0)
    Laya.stage.addChild(daijiArm)
    daijiArm.pos(w / 2, h / 2 + heightOffset)
    daijiArm.play(0, true)

    const layout = () => {
      if (!host.value || destroyed) return
      const nw = Math.max(1, host.value.clientWidth)
      const nh = Math.max(1, host.value.clientHeight)
      Laya.stage.width = nw
      Laya.stage.height = nh
      const scale = Math.max(nw / 900, nh / 650) * 1.05
      for (const arm of [beijingArm, daijiArm]) {
        if (!arm) continue
        arm.scale(scale, scale)
        arm.pos(nw / 2, nh / 2 + Math.round(nh * 0.06))
      }
    }
    layout()
    resizeObserver?.disconnect()
    resizeObserver = new ResizeObserver(layout)
    resizeObserver.observe(el)
  } catch (err) {
    console.warn('[laya wallpaper]', id, err)
  }
}

function tearDownStage(): void {
  resizeObserver?.disconnect()
  resizeObserver = null
  const Laya = window.Laya
  try {
    Laya?.stage?.destroyChildren()
  } catch {
    /* ignore */
  }
  host.value?.replaceChildren()
}

watch(
  () => props.spineId,
  (id) => {
    void mount(id)
  },
)

onMounted(() => {
  void mount(props.spineId)
})

onBeforeUnmount(() => {
  destroyed = true
  tearDownStage()
})
</script>

<template>
  <div ref="host" class="laya-wallpaper" aria-hidden="true"></div>
</template>

<style scoped>
.laya-wallpaper {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
</style>
