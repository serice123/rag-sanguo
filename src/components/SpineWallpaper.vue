<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  Skeleton,
  SkeletonBinary,
  SpineCanvas,
  Vector2,
  type SpineCanvasApp,
} from '@esotericsoftware/spine-webgl'
import { wallpaperUrl } from '@/store/workspace'

const props = defineProps<{
  spineId: string
}>()

const emit = defineEmits<{
  error: []
}>()

const host = ref<HTMLDivElement | null>(null)
let canvasEl: HTMLCanvasElement | null = null
let spineCanvas: SpineCanvas | null = null
let resizeObserver: ResizeObserver | null = null
let destroyed = false

interface Layer {
  skeleton: Skeleton
  state: AnimationState
}

function basePath(id: string): string {
  return wallpaperUrl(`hdyn/${id}/`).replace(/\/?$/, '/')
}

function buildLayer(assetManager: { require: (path: string) => unknown }, name: string): Layer | null {
  try {
    const atlas = assetManager.require(`${name}.atlas`) as ConstructorParameters<typeof AtlasAttachmentLoader>[0]
    const binary = new SkeletonBinary(new AtlasAttachmentLoader(atlas))
    const data = binary.readSkeletonData(assetManager.require(`${name}.skel`) as Uint8Array)
    const skeleton = new Skeleton(data)
    skeleton.setToSetupPose()
    skeleton.updateWorldTransform()
    const state = new AnimationState(new AnimationStateData(data))
    const animations = data.animations
    if (animations.length) {
      const prefer = animations.find((a) => /daiji|idle|stand|play/i.test(a.name)) ?? animations[0]
      state.setAnimation(0, prefer.name, true)
    }
    return { skeleton, state }
  } catch (err) {
    console.warn('[spine] layer fail', name, err)
    return null
  }
}

function fitCanvas(hostEl: HTMLElement, canvas: HTMLCanvasElement): void {
  const w = Math.max(1, hostEl.clientWidth)
  const h = Math.max(1, hostEl.clientHeight)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.floor(w * dpr)
  canvas.height = Math.floor(h * dpr)
  canvas.style.width = `${w}px`
  canvas.style.height = `${h}px`
}

function mount(id: string): void {
  try {
    tearDown()
    destroyed = false
    const el = host.value
    if (!el) return

    canvasEl = document.createElement('canvas')
    canvasEl.className = 'spine-canvas'
    el.appendChild(canvasEl)
    fitCanvas(el, canvasEl)

    const pathPrefix = basePath(id)
    let beijing: Layer | null = null
    let daiji: Layer | null = null
    let scale = 1
    let ox = 0
    let oy = 0
    let ready = false

    const layout = () => {
      if (!spineCanvas || !canvasEl || destroyed) return
      const w = canvasEl.clientWidth || 1
      const h = canvasEl.clientHeight || 1
      spineCanvas.renderer.camera.setViewport(w, h)
      spineCanvas.renderer.camera.position.x = w / 2
      spineCanvas.renderer.camera.position.y = h / 2
      spineCanvas.renderer.camera.update()

      const layer = daiji ?? beijing
      if (!layer) return
      const offset = new Vector2()
      const size = new Vector2()
      layer.skeleton.getBounds(offset, size)
      const bw = Math.max(Math.abs(size.x), 1)
      const bh = Math.max(Math.abs(size.y), 1)
      scale = Math.max(w / bw, h / bh) * 1.06
      ox = w / 2
      oy = h * 0.4
    }

    const app: SpineCanvasApp = {
      loadAssets(canvas) {
        canvas.assetManager.loadTextureAtlas('beijing.atlas')
        canvas.assetManager.loadBinary('beijing.skel')
        canvas.assetManager.loadTextureAtlas('daiji.atlas')
        canvas.assetManager.loadBinary('daiji.skel')
      },
      initialize(canvas) {
        if (destroyed) return
        beijing = buildLayer(canvas.assetManager, 'beijing')
        daiji = buildLayer(canvas.assetManager, 'daiji')
        if (!beijing && !daiji) {
          emit('error')
          return
        }
        ready = true
        layout()
      },
      update(_canvas, delta) {
        if (!ready || destroyed) return
        if (beijing) {
          beijing.state.update(delta)
          beijing.state.apply(beijing.skeleton)
          beijing.skeleton.updateWorldTransform()
        }
        if (daiji) {
          daiji.state.update(delta)
          daiji.state.apply(daiji.skeleton)
          daiji.skeleton.updateWorldTransform()
        }
      },
      render(canvas) {
        if (!ready || destroyed) return
        canvas.clear(0, 0, 0, 0)
        const renderer = canvas.renderer
        renderer.begin()
        for (const layer of [beijing, daiji]) {
          if (!layer) continue
          layer.skeleton.x = ox
          layer.skeleton.y = oy
          layer.skeleton.scaleX = scale
          layer.skeleton.scaleY = scale
          renderer.drawSkeleton(layer.skeleton, true)
        }
        renderer.end()
      },
      error(_canvas, errors) {
        console.warn('[spine wallpaper]', id, errors)
        emit('error')
      },
    }

    spineCanvas = new SpineCanvas(canvasEl, { app, pathPrefix })

    resizeObserver = new ResizeObserver(() => {
      if (!canvasEl || !host.value || destroyed) return
      fitCanvas(host.value, canvasEl)
      layout()
    })
    resizeObserver.observe(el)
  } catch (err) {
    console.warn('[spine wallpaper mount]', id, err)
    emit('error')
  }
}

function tearDown(): void {
  destroyed = true
  resizeObserver?.disconnect()
  resizeObserver = null
  spineCanvas = null
  canvasEl?.remove()
  canvasEl = null
  host.value?.replaceChildren()
}

watch(
  () => props.spineId,
  (id) => mount(id),
)

onMounted(() => mount(props.spineId))
onBeforeUnmount(() => tearDown())
</script>

<template>
  <div ref="host" class="spine-wallpaper" aria-hidden="true"></div>
</template>

<style scoped>
.spine-wallpaper {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
</style>
