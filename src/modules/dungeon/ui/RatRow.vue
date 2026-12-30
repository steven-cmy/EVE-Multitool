<template>
  <li class="rat" :class="{ on }" data-test="rat">
    <button type="button" :aria-expanded="open" @click="toggle">
      <img v-if="icon" :src="icon" alt="" loading="lazy" class="icon" />
      <KindIcon v-else kind="spawn" class="icon" />
      <span class="name">
        <strong>{{ rat.count ? range(rat.count) : '?' }} ×</strong> {{ ratName(rat) }}
        <small v-if="rat.friend" class="muted">{{ $t('dungeon.rats.friend') }}</small>
      </span>
      <RatMarks :rats="[rat]" />
      <span class="figures">
        <template v-if="one">
          <span
            ><small>{{ $t('dungeon.rats.hp') }}</small> {{ range(one.hp) }}</span
          >
          <span
            ><small>{{ $t('dungeon.rats.dps') }}</small> {{ range(one.dps) }}</span
          >
          <span
            ><small>{{ $t('dungeon.rats.reach') }}</small>
            {{ one.reach[1] ? range(one.reach, away) : '—' }}</span
          >
          <span><RangePrice :value="one.bounty" /></span>
        </template>
        <small v-else>{{ $t('dungeon.rats.statsUnknown') }}</small>
      </span>
      <small v-if="rat.trigger" class="trigger">{{ trigger(rat.trigger) }}</small>
    </button>
    <div v-if="open" class="more" data-test="rat-more">
      <p v-if="places" class="muted">{{ places }}</p>
      <p v-if="!rat.count" class="muted">{{ $t('dungeon.rats.countUnknown') }}</p>
      <p v-if="rat.name" class="muted">
        {{ $t('dungeon.rats.nameUnknown') }} {{ $t('dungeon.rats.wiki', { text: rat.name }) }}
      </p>
      <p v-if="rat.more" class="muted">{{ $t('dungeon.rats.more') }}</p>
      <template v-for="kind in rat.kinds" :key="kind.id">
        <p v-if="kind.forms.length > 1" class="muted">
          {{ $t('dungeon.rats.sameName', { count: kind.forms.length }) }}
        </p>
        <RatDetail v-for="form in kind.forms" :key="form.id" :id="form.id" :stats="form.stats" />
        <RatDetail v-if="!kind.forms.length" :id="kind.id" />
      </template>
      <template v-if="rat.drops.length">
        <h5>{{ $t('dungeon.rats.drops.title') }}</h5>
        <DropList :drops="rat.drops" />
      </template>
    </div>
  </li>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { getImageUrl } from '@/core/images';
import { figures, type Group, type Rat } from '../domain/spawns';
import DropList from './DropList.vue';
import KindIcon from './KindIcon.vue';
import RangePrice from './RangePrice.vue';
import RatDetail from './RatDetail.vue';
import RatMarks from './RatMarks.vue';
import { RATS, useRatText } from './useRatText';

/** 一行怪：收起时是数量、名字、特殊标记和一只的数值，点开是详细数据 */
const props = defineProps<{
  rat: Rat;
  /** 在图上选中的刷新区里 */
  on?: boolean;
  /** 几处合成一行时，写出在哪几处 */
  groups?: readonly Group[];
}>();
const emit = defineEmits<{ pick: [] }>();
const data = inject(RATS);
const { away, range, ratName, roomOf, trigger, wave, where } = useRatText(() => data?.value);
const open = ref(false);
const toggle = () => {
  open.value = !open.value;
  emit('pick');
};
const one = computed(() => figures(props.rat));
const icon = computed(() => {
  const [kind] = props.rat.kinds;
  return kind && getImageUrl({ category: 'types', id: kind.id, variation: 'icon', size: 64 });
});
const places = computed(() =>
  props.groups
    ?.map((group) => [roomOf(group), wave(group), where(group)].filter(Boolean).join(' · '))
    .join('; '),
);
</script>

<style scoped>
.rat {
  border-bottom: 1px solid var(--line);
}
.rat.on {
  background: var(--accent-soft);
}
button {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  gap: 2px var(--s2);
  align-items: center;
  width: 100%;
  padding: var(--s2);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  color: var(--text);
  background: none;
  border: 0;
  cursor: pointer;
}
button:hover {
  background: var(--button-bg-hover);
}
.icon {
  width: 32px;
  height: 32px;
}
.name {
  overflow-wrap: anywhere;
}
.figures {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-column: 1 / -1;
  gap: 0 var(--s3);
}
.figures small,
.muted {
  color: var(--muted);
}
.trigger {
  grid-column: 1 / -1;
  color: #ff9d96;
}
.more {
  padding: 0 var(--s2) var(--s2);
}
.more p,
h5 {
  margin: 0 0 var(--s1);
  font-size: var(--t-sm);
}
</style>
