<script setup lang="ts">
import { computed } from 'vue'

/** 纯内联 SVG 图标集：零依赖、零网络请求，随主题自动继承 currentColor */
const props = withDefaults(
  defineProps<{ name: string; size?: number | string; stroke?: number }>(),
  { size: 18, stroke: 1.6 },
)

const ICONS: Record<string, string[]> = {
  seal: ['M5 5h14v14H5z', 'M9 9h6', 'M12 9v8', 'M7 19h10'],
  eye: ['M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  compass: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M15.5 8.5l-2 5-5 2 2-5 5-2Z'],
  flame: ['M12 3c1 4-3 5-3 9a3 3 0 0 0 6 0c0-1-.5-2-.5-2 2 1 3.5 3 3.5 5a6 6 0 0 1-12 0c0-4 4-6 6-12Z'],
  gate: ['M4 21V8l8-5 8 5v13', 'M9 21v-8h6v8', 'M4 12h16'],
  blade: ['M4 20l12-12', 'M14 4l6 6-4 1-3-3 1-4Z', 'M4 16l4 4'],
  scroll: ['M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6', 'M8 8h8', 'M8 12h8', 'M8 16h5'],
  fan: ['M12 21C7 17 3 13 3 8a9 9 0 0 1 18 0c0 5-4 9-9 13Z', 'M12 21V9', 'M12 15l-5-5', 'M12 15l5-5'],
  plus: ['M12 5v14', 'M5 12h14'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'M20 20l-4.2-4.2'],
  sliders: ['M4 7h9', 'M17 7h3', 'M4 17h3', 'M11 17h9', 'M13 4v6', 'M7 14v6'],
  sun: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'M12 1v2', 'M12 21v2', 'M1 12h2', 'M21 12h2', 'M4.2 4.2l1.4 1.4', 'M18.4 18.4l1.4 1.4', 'M19.8 4.2l-1.4 1.4', 'M5.6 18.4l-1.4 1.4'],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z'],
  'panel-right': ['M4 5h16v14H4z', 'M15 5v14'],
  'panel-left': ['M4 5h16v14H4z', 'M9 5v14'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  send: ['M21 3L3 11l7 2 2 7 9-17Z', 'M10 13L21 3'],
  stop: ['M7 7h10v10H7z'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  refresh: ['M20 11a8 8 0 1 0-2 6', 'M20 5v6h-6'],
  'thumb-up': ['M7 10v10H4V10h3Z', 'M7 10l4-7c1.6 0 2.5 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 19H7'],
  'thumb-down': ['M7 10v10H4V10h3Z', 'M7 10l4-7c1.6 0 2.5 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 19H7'],
  'chevron-down': ['M6 9l6 6 6-6'],
  'chevron-right': ['M9 6l6 6-6 6'],
  'arrow-right': ['M4 12h16', 'M14 6l6 6-6 6'],
  book: ['M4 5c3-1.5 6-1.5 8 0 2-1.5 5-1.5 8 0v14c-3-1.5-6-1.5-8 0-2-1.5-5-1.5-8 0V5Z', 'M12 5v14'],
  database: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3Z', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6'],
  layers: ['M12 3l9 5-9 5-9-5 9-5Z', 'M3 13l9 5 9-5', 'M3 16.5l9 4.5 9-4.5'],
  sparkles: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z', 'M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z'],
  link: ['M10 13a5 5 0 0 0 7.5.5l2-2A5 5 0 0 0 12.5 4.5l-1 1', 'M14 11a5 5 0 0 0-7.5-.5l-2 2A5 5 0 0 0 11.5 19.5l1-1'],
  quote: ['M10 7H6v5h4v5H6', 'M20 7h-4v5h4v5h-4'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  history: ['M3 12a9 9 0 1 0 3-6.7', 'M3 4v4h4', 'M12 8v4l3 2'],
  zap: ['M13 2L4 14h7l-1 8 9-12h-7l1-8Z'],
  check: ['M4 12l5 5L20 6'],
  alert: ['M12 3l10 18H2L12 3Z', 'M12 9v5', 'M12 17h.01'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7v5l3 2'],
  cpu: ['M7 7h10v10H7z', 'M9 2v3', 'M15 2v3', 'M9 19v3', 'M15 19v3', 'M2 9h3', 'M2 15h3', 'M19 9h3', 'M19 15h3'],
  filter: ['M3 5h18l-7 8v6l-4-2v-4L3 5Z'],
  target: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M12 12h.01'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 11v5', 'M12 8h.01'],
  trash: ['M4 7h16', 'M9 7V5h6v2', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
  more: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  branch: ['M6 4v10a4 4 0 0 0 4 4h8', 'M18 14v4', 'M4 4a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z', 'M16 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z'],
  keyboard: ['M3 6h18v12H3z', 'M7 10h.01', 'M11 10h.01', 'M15 10h.01', 'M8 14h8'],
  file: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
}

const paths = computed(() => ICONS[props.name] ?? ICONS.sparkles)
const flip = computed(() => props.name === 'thumb-down')
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="stroke"
    stroke-linecap="round"
    stroke-linejoin="round"
    :transform="flip ? 'rotate(180 12 12)' : undefined"
    aria-hidden="true"
    focusable="false"
  >
    <path v-for="(d, i) in paths" :key="i" :d="d" />
  </svg>
</template>
