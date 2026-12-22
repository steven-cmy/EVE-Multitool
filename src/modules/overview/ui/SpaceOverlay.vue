<template>
  <svg class="overlay" aria-hidden="true">
    <defs>
      <radialGradient id="overview-damage">
        <stop offset="0" stop-color="#f00" stop-opacity="0" />
        <stop offset="0.74" stop-color="#f00" stop-opacity="0.6" />
        <stop offset="0.78" stop-color="#f00" />
        <stop offset="1" stop-color="#f00" stop-opacity="0" />
      </radialGradient>
    </defs>

    <svg v-for="(item, place) in damage" :key="item.id" v-bind="at(item)" class="damage">
      <circle
        :r="DAMAGE[place]![0] / 2"
        fill="url(#overview-damage)"
        :opacity="DAMAGE[place]![1]"
      />
    </svg>

    <svg v-for="item in inRange" :key="item.id" v-bind="at(item)" class="range">
      <path d="M-2-10H2M-2 10H2M-10-2V2M10-2V2" />
    </svg>

    <svg v-for="item in locked" :key="item.id" v-bind="at(item)" class="target">
      <path
        v-if="crosshair"
        class="crosshair"
        :opacity="item.id === activeId ? 0.2 : 0.1"
        d="M-4000 0H-46M46 0H4000M0-4000V-46M0 46V4000"
      />
      <g :opacity="item.id === activeId ? 0.5 : 0.2">
        <circle r="43" />
        <path d="M0-48V-43M0 48V43M-48 0H-43M48 0H43" />
      </g>
      <template v-if="item.id === activeId">
        <path opacity="0.6" d="M0-40V-31M0 40V31M-40 0H-31M40 0H31" />
        <path
          class="arrows"
          d="M-6-54L0-48L6-54M-6 54L0 48L6 54M-54-6L-48 0L-54 6M54-6L48 0L54 6"
        />
      </template>
    </svg>

    <template v-if="hairlines && active">
      <g class="link">
        <line x1="50%" y1="92%" :x2="`${active.x}%`" :y2="`${active.y}%`" />
        <line :x1="`${active.x}%`" :y1="`${active.y}%`" x2="92%" y2="23%" />
      </g>
      <svg x="50%" y="92%" class="part">
        <circle r="20" />
        <image :href="typeIconUrl(MODULE)" x="-16" y="-16" width="32" height="32" />
      </svg>
      <svg x="92%" y="10%" class="part">
        <circle r="24" />
        <image
          :href="typeIconUrl(active.typeID)"
          x="-22"
          y="-22"
          width="44"
          height="44"
          clip-path="circle(22px)"
        />
      </svg>
      <svg x="92%" y="23%" class="part">
        <circle r="12" />
        <image :href="typeIconUrl(MODULE)" x="-10" y="-10" width="20" height="20" />
      </svg>
    </template>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { SampleObject } from '@/modules/overview/domain/samples';
import { typeIconUrl } from '@/shared/type/iconUrl';

/** bracket 下面那层：锁定圈和锁定线、伤害来源、锁定距离标记、装备连线。尺寸照游戏原图，单位是像素 */
const props = defineProps<{
  locked: SampleObject[];
  activeId?: string;
  crosshair: boolean;
  hairlines: boolean;
  /** 伤害从高到低，最多五个 */
  damage: SampleObject[];
  inRange: SampleObject[];
}>();

/** 连线两端示例用的装备：跃迁扰频器 II */
const MODULE = 448;

/** 伤害最高的五个对象：光圈直径和不透明度 */
const DAMAGE = [
  [100, 0.25],
  [90, 0.2],
  [80, 0.15],
  [75, 0.12],
  [70, 0.08],
] as const;

const at = (item: SampleObject) => ({ x: `${item.x}%`, y: `${item.y}%` });
const active = computed(() => props.locked.find((item) => item.id === props.activeId));
</script>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #fff;
  pointer-events: none;
}
.overlay svg {
  overflow: visible;
}
.damage {
  stroke: none;
}
.range {
  stroke-width: 1.5;
  opacity: 0.3;
}
.crosshair {
  shape-rendering: crispEdges;
}
.arrows {
  stroke-width: 3;
  opacity: 0.4;
  animation: overview-turn 3.5s linear infinite;
}
@keyframes overview-turn {
  to {
    transform: rotate(-360deg);
  }
}
.link {
  stroke: rgb(190 220 205 / 55%);
  stroke-width: 0.75;
}
.part {
  fill: #0a1014;
  stroke: rgb(255 255 255 / 45%);
}
@media (prefers-reduced-motion: reduce) {
  .arrows {
    animation: none;
  }
}
</style>
