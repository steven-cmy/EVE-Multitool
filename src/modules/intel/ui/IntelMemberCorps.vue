<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import EntityLink from '@/shared/entity/EntityLink.vue';
import { sortMembers, type MemberSort } from '../domain/members';
import IntelImage from './IntelImage.vue';
import { useFormat } from './useFormat';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 联盟现在的成员军团和人数 */
const props = defineProps<{
  corporations: number[];
  sizes: Map<number, number | undefined>;
  read: number;
  complete: boolean;
  failed: number;
  people: number;
  nameOf: (id: number) => string;
}>();

const { locale } = useI18n();
const { number } = useFormat();
const sort = ref<MemberSort>('size');
keepOnBack('intel.memberSort', sort);
// 人数没读完时先按名称排，读完一次换成按人数，免得列表一直跳
const order = computed<MemberSort>(() => (props.complete ? sort.value : 'name'));
const rows = computed(() =>
  sortMembers(
    props.corporations,
    order.value,
    order.value === 'size' ? props.sizes : new Map(),
    props.nameOf,
    locale.value,
  ),
);
const sizeText = (id: number) => {
  const size = props.sizes.get(id);
  return size === undefined ? '—' : number(size);
};
</script>

<template>
  <div class="intel-members-bar">
    <n-radio-group v-model:value="sort" size="small" name="intel-member-sort">
      <n-radio-button value="size">{{ $t('intel.sortSize') }}</n-radio-button>
      <n-radio-button value="name">{{ $t('intel.sortName') }}</n-radio-button>
    </n-radio-group>
    <span class="intel-muted">
      <template v-if="!complete">
        {{ $t('intel.sizeProgress', { done: number(read), total: number(corporations.length) }) }}
      </template>
      <template v-else-if="failed">
        {{ $t('intel.sizeFailed', { count: number(failed) }) }}
      </template>
      <template v-else>{{ $t('intel.members') }}: {{ number(people) }}</template>
    </span>
  </div>
  <p v-if="!rows.length" class="intel-muted">{{ $t('intel.none') }}</p>
  <ol v-else class="intel-timeline">
    <li v-for="id in rows" :key="id">
      <IntelImage :id="id" category="corporations" />
      <span class="intel-grow"><EntityLink kind="corporation" :id="id" :name="nameOf(id)" /></span>
      <span class="intel-member-size">{{ sizeText(id) }}</span>
    </li>
  </ol>
</template>

<style scoped>
.intel-members-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s3) var(--s6);
  margin-bottom: var(--s3);
}
.intel-member-size {
  padding-right: var(--s5);
  font-variant-numeric: tabular-nums;
}
</style>
