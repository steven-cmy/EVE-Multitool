<template>
  <div ref="root" class="hud">
    <svg v-if="link" class="link" aria-hidden="true">
      <polyline :points="link" />
    </svg>

    <div class="targets" role="group" :aria-label="$t('overview.preview.targets')">
      <div
        v-for="item in targets"
        :key="item.object.id"
        class="target"
        :class="{ on: item.object.id === activeId }"
      >
        <button
          type="button"
          class="face"
          :aria-pressed="item.object.id === activeId"
          :title="item.health && healthText(item.health)"
          @click="emit('choose', item.object.id, $event)"
        >
          <svg class="gauge" viewBox="-47 -47 94 94" aria-hidden="true">
            <image
              :href="typeIconUrl(item.object.typeID)"
              x="-25"
              y="-25"
              width="50"
              height="50"
              clip-path="circle(24px)"
            />
            <template v-if="item.health">
              <g v-for="bar in BARS" :key="bar.layer" :class="bar.layer">
                <path class="lost" :d="bar.path" />
                <path
                  class="left"
                  :d="bar.path"
                  pathLength="1"
                  :stroke-dasharray="`${item.health[bar.layer]} 2`"
                />
              </g>
            </template>
            <circle class="rim" r="44" />
            <path v-if="item.object.id === activeId" class="arrows" :d="ARROWS" />
          </svg>
          <ColorTag v-if="item.flag" class="tag" v-bind="item.flag" />
        </button>
        <span class="name full">{{ item.name }}</span>
        <span v-if="item.type" class="name">{{ item.type }}</span>
        <span>{{ formatDistance(item.object.distance) }}</span>
        <div class="weapons" :class="{ many: item.modules.length > 2 }">
          <button
            v-for="index in item.modules"
            :key="index"
            type="button"
            class="weapon"
            :data-weapon="index"
            :title="moduleName(index)"
            :aria-label="moduleName(index)"
            @click="emit('module', index)"
            @mouseenter="hovered = index"
            @mouseleave="hovered = undefined"
          >
            <img :src="typeIconUrl(modules[index]!.typeID)" alt="" />
          </button>
        </div>
      </div>
    </div>

    <div class="modules" role="group" :aria-label="$t('overview.preview.modules')">
      <button
        v-for="(module, index) in modules"
        :key="index"
        type="button"
        class="module"
        :class="[states[index]!.status, { hovered: hovered === index }]"
        :data-module="index"
        :title="moduleName(index)"
        :aria-label="moduleName(index)"
        :aria-pressed="states[index]!.status !== 'idle'"
        @click="emit('module', index)"
        @mouseenter="hovered = index"
        @mouseleave="hovered = undefined"
      >
        <img :src="typeIconUrl(module.typeID)" alt="" />
        <svg
          v-if="sinceOf(index)"
          :key="sinceOf(index)"
          class="cycle"
          viewBox="-24 -24 48 48"
          aria-hidden="true"
        >
          <circle r="21.5" pathLength="1" :style="{ animationDuration: `${module.cycle}ms` }" />
        </svg>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  isRunning,
  type Health,
  type ModuleState,
  type ShipModule,
} from '@/modules/overview/domain/combat';
import { formatDistance } from '@/modules/overview/domain/preview';
import type { SampleObject } from '@/modules/overview/domain/samples';
import type { ScreenPoint } from '@/modules/overview/domain/view';
import { typeIconUrl } from '@/shared/type/iconUrl';
import { useTypeNames } from '@/shared/type/useTypeNames';
import ColorTag from './ColorTag.vue';

export interface Target {
  object: SampleObject;
  /** 画面里的位置；转到镜头后面时没有 */
  at?: ScreenPoint;
  name: string;
  type?: string;
  flag?: { state: number; color: string; blink?: boolean };
  health?: Health;
  /** 正在对它用的装备（按钮序号） */
  modules: number[];
}

/** 太空画面上面那层：右上角锁定的目标，底部自己的装备，以及指向运行中的装备时的连线 */
const props = defineProps<{
  targets: Target[];
  activeId?: string;
  modules: readonly ShipModule[];
  states: ModuleState[];
  hairlines: boolean;
}>();
const emit = defineEmits<{ choose: [id: string, event: MouseEvent]; module: [index: number] }>();
const { t } = useI18n();
const names = useTypeNames();

/** 血量环：从左下经过上方到右下共 270 度，掉血时从右下往回缩。半径照游戏原图 */
const arc = (radius: number) => {
  const side = (radius * Math.SQRT1_2).toFixed(2);
  return `M-${side} ${side}A${radius} ${radius} 0 1 1 ${side} ${side}`;
};
const BARS = [
  { layer: 'shield', path: arc(38) },
  { layer: 'armor', path: arc(33) },
  { layer: 'hull', path: arc(28) },
] as const;
const ARROWS = 'M-6-56L0-50L6-56M-6 56L0 50L6 56M-56-6L-50 0L-56 6M56-6L50 0L56 6';

const percent = (value: number) => Math.floor(value * 100);
const healthText = (health: Health) =>
  t('overview.preview.health', {
    shield: percent(health.shield),
    armor: percent(health.armor),
    hull: percent(health.hull),
  });
const moduleName = (index: number) => names.nameOf(props.modules[index]!.typeID);
const sinceOf = (index: number) => {
  const state = props.states[index]!;
  return isRunning(state) ? state.since : undefined;
};

/** 指向装备按钮或目标下面的装备图标时，两边一起高亮，并把装备、对象和目标栏连起来 */
const hovered = ref<number>();
const root = useTemplateRef<HTMLElement>('root');
const link = ref<string>();
watch(
  () => [hovered.value, props.hairlines, props.targets, props.states] as const,
  () => {
    link.value = undefined;
    const index = hovered.value;
    const box = root.value?.getBoundingClientRect();
    if (index === undefined || !props.hairlines || !box) return;
    const target = props.targets.find((item) => item.modules.includes(index));
    if (!target) return;
    const center = (selector: string) => {
      const rect = root.value!.querySelector(selector)?.getBoundingClientRect();
      return rect && [rect.x + rect.width / 2 - box.x, rect.y + rect.height / 2 - box.y];
    };
    const bracket = target.at && [
      (target.at.x / 100) * box.width,
      (target.at.y / 100) * box.height,
    ];
    link.value = [center(`[data-module="${index}"]`), bracket, center(`[data-weapon="${index}"]`)]
      .filter((point) => point !== undefined)
      .map((point) => point!.map((value) => value.toFixed(1)).join(','))
      .join(' ');
  },
  { deep: true, flush: 'post' },
);
</script>

<style scoped>
.hud {
  position: absolute;
  z-index: 2;
  inset: 0;
  container: hud / size;
  color: #fff;
  font-size: 11px;
  line-height: 1.25;
  pointer-events: none;
}
button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  pointer-events: auto;
}
.link {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: rgb(190 220 205 / 55%);
  stroke-width: 0.75;
}

/* 目标栏：先锁定的在最右边，往左排，放不下就换行 */
.targets {
  position: absolute;
  top: 8px;
  right: 8px;
  left: 8px;
  display: flex;
  flex-flow: row-reverse wrap;
  gap: 6px;
}
.target {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 84px;
  text-shadow: 1px 1px 1px #000;
}
.face {
  position: relative;
  width: 76px;
  height: 76px;
  border-radius: 50%;
  opacity: 0.8;
}
.face:hover {
  background: rgb(255 255 255 / 10%);
}
.on .face {
  opacity: 1;
}
.gauge {
  display: block;
  overflow: visible;
  fill: none;
  stroke: #fff;
}
.tag {
  position: absolute;
  bottom: 0;
  left: calc(50% - 5px);
}
.lost,
.left {
  stroke-width: 4;
}
.lost {
  stroke: rgb(255 40 30 / 55%);
}
.left {
  stroke: #d5dadc;
}
.rim {
  opacity: 0.25;
}
.on .rim {
  opacity: 0.5;
}
.arrows {
  stroke-width: 3;
  opacity: 0.4;
  animation: hud-turn 3.5s linear infinite;
}
.name {
  overflow: hidden;
  max-width: 100%;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 长名字折成两行 */
.full {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  text-align: center;
  white-space: normal;
}
.weapons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 2px;
}
.weapon,
.weapon img {
  display: block;
  width: 28px;
  height: 28px;
}
.many .weapon,
.many .weapon img {
  width: 21px;
  height: 21px;
}

/* 装备按钮 */
.modules {
  position: absolute;
  right: 0;
  bottom: 12px;
  left: 0;
  display: flex;
  justify-content: center;
  gap: 4px;
}
.module {
  position: relative;
  width: 48px;
  height: 48px;
  border: 1px solid rgb(255 255 255 / 25%);
  border-radius: 50%;
  background: rgb(20 26 30 / 85%);
}
.module:active:not(.stopping) {
  transform: translateY(2px);
}
.module.hovered {
  background: rgb(70 80 86 / 85%);
}
.module.stopping {
  cursor: default;
}
.module img {
  display: block;
  width: 32px;
  height: 32px;
  margin: auto;
}
.waiting img {
  animation: hud-wait 0.5s steps(1) infinite;
}
/* 运行中绿光、停止中红光，都在闪 */
.active::before,
.stopping::before {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: 50%;
  box-shadow:
    0 0 8px 2px var(--glow),
    inset 0 0 8px 2px var(--glow);
  animation: hud-glow 1s ease-in-out infinite alternate;
}
.active {
  --glow: rgb(80 220 55 / 85%);
}
.stopping {
  --glow: rgb(255 45 10 / 85%);
}
.cycle {
  position: absolute;
  inset: -1px;
  fill: none;
  stroke: rgb(255 255 255 / 65%);
  stroke-width: 3;
  transform: rotate(90deg);
}
.cycle circle {
  stroke-dasharray: 1 2;
  animation: hud-cycle linear infinite;
}
@keyframes hud-cycle {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes hud-glow {
  to {
    opacity: 0.25;
  }
}
@keyframes hud-wait {
  50% {
    opacity: 0.25;
  }
}
@keyframes hud-turn {
  to {
    transform: rotate(-360deg);
  }
}
@media (max-width: 480px) {
  .target {
    width: 72px;
  }
  .face {
    width: 62px;
    height: 62px;
  }
}
/* 画面矮时按钮缩小，少挡一些 bracket */
@container hud (max-height: 380px) {
  .target {
    width: 72px;
  }
  .face {
    width: 54px;
    height: 54px;
  }
  .weapon,
  .weapon img {
    width: 21px;
    height: 21px;
  }
  .module {
    width: 40px;
    height: 40px;
  }
  .module img {
    width: 27px;
    height: 27px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .arrows,
  .active::before,
  .stopping::before,
  .waiting img {
    animation: none;
  }
  .waiting img {
    opacity: 0.5;
  }
}
</style>
