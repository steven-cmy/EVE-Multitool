<template>
  <dl class="type-bars">
    <div v-for="(type, index) in DAMAGE_TYPES" :key="type" :class="`is-${type}`">
      <dt :class="{ hidden: compact }">{{ $t(`fitting.conditions.${type}`) }}</dt>
      <dd class="num" :style="{ '--fill': `${(fills[index] ?? 0) * 100}%` }">
        {{ labels[index] }}
      </dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { DAMAGE_TYPES } from '../domain/data';

/** 四种伤害一排，各用自己的颜色，按比例填充；compact 时类型名只给读屏软件 */
defineProps<{
  /** 0–1，按 DAMAGE_TYPES 的顺序 */
  fills: readonly number[];
  labels: readonly string[];
  compact?: boolean;
}>();
</script>

<style scoped>
.type-bars {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px;
  margin: 0;
}
.type-bars dt {
  color: var(--muted);
  font-size: var(--t-sm);
  text-align: center;
}
.type-bars dt.hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
/* 和物品详情页、装配页的抗性条同一种画法 */
.type-bars dd {
  margin: 0;
  padding: 2px var(--s1);
  background: linear-gradient(to right, var(--c) var(--fill), #1c2329 var(--fill));
  color: #fff;
  text-align: center;
  text-shadow: 0 0 2px #000;
  white-space: nowrap;
}
.is-em {
  --c: #1f76b8;
}
.is-thermal {
  --c: #b53a34;
}
.is-kinetic {
  --c: #6e757b;
}
.is-explosive {
  --c: #b7791f;
}
</style>
