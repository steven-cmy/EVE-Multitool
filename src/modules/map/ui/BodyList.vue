<template>
  <div class="body-list">
    <n-input
      v-model:value="query"
      size="small"
      clearable
      :placeholder="$t('map.local.filter')"
      :aria-label="$t('map.local.filter')"
    />
    <p class="muted">{{ $t('map.local.distanceFrom', { name: reference?.name ?? '—' }) }}</p>
    <p v-if="!nodes.length" class="muted">{{ $t('map.local.noMatch') }}</p>
    <ul v-else>
      <li v-for="node in nodes" :key="node.body.id">
        <div class="row">
          <button
            v-if="node.moons.length"
            type="button"
            class="fold"
            :aria-expanded="isOpen(node)"
            :aria-label="$t('map.local.moons', { name: node.body.name, count: node.moons.length })"
            :data-test="`moons-${node.body.id}`"
            @click="toggle(node)"
          >
            <n-icon :component="isOpen(node) ? ChevronDown : ChevronRight" :size="14" />
          </button>
          <span v-else class="fold" />
          <BodyRow
            :body="node.body"
            :meters="node.meters"
            :active="node.body.id === selected"
            :count="node.moons.length"
            @select="(id) => emit('select', id)"
          />
        </div>
        <ul v-if="node.moons.length && isOpen(node)" class="moons">
          <li v-for="moon in node.moons" :key="moon.body.id" class="row">
            <BodyRow
              :body="moon.body"
              :meters="moon.meters"
              :active="moon.body.id === selected"
              @select="(id) => emit('select', id)"
            />
          </li>
        </ul>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, ChevronRight } from '@vicons/tabler';
import { bodyTree, type BodyNode } from '../domain/bodyTree';
import type { SystemBody } from '../domain/systemBodies';
import BodyRow from './BodyRow.vue';

/** 实体列表：卫星收在行星下面，按到参照点的距离排，也是不用画布时选实体的入口 */
const props = defineProps<{
  bodies: readonly SystemBody[];
  reference?: SystemBody;
  selected?: number;
}>();
const emit = defineEmits<{ select: [id: number] }>();
/** 展开了的行星 */
const opened = defineModel<ReadonlySet<number>>('opened', { required: true });
const query = ref('');

const nodes = computed(() =>
  bodyTree(props.bodies, props.reference?.position ?? [0, 0, 0], query.value),
);
/** 筛选时自动展开的里面，又被用户收起的 */
const shut = ref<ReadonlySet<number>>(new Set());
watch(query, () => (shut.value = new Set()));
const isOpen = ({ body, open }: BodyNode) =>
  opened.value.has(body.id) || (open && !shut.value.has(body.id));
const flip = (ids: ReadonlySet<number>, id: number, on: boolean) =>
  new Set(on ? [...ids, id] : [...ids].filter((other) => other !== id));
const toggle = (node: BodyNode) => {
  const { id } = node.body;
  const open = !isOpen(node);
  opened.value = flip(opened.value, id, open);
  shut.value = flip(shut.value, id, !open);
};
// 选中了卫星时，看得到它在哪一行
watch(
  () => props.bodies.find(({ id }) => id === props.selected),
  (body) => {
    if (body?.kind !== 'moon' || !body.parentID || opened.value.has(body.parentID)) return;
    opened.value = flip(opened.value, body.parentID, true);
  },
  { immediate: true },
);
</script>

<style scoped>
.body-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.body-list p,
.body-list ul {
  margin: 0;
  padding: 0;
}
.body-list ul {
  list-style: none;
}
.row {
  display: flex;
  border-top: 1px solid var(--line);
}
.body-list .moons {
  padding-left: 40px;
}
.fold {
  display: flex;
  flex: 0 0 24px;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
}
button.fold {
  cursor: pointer;
}
button.fold:hover {
  background: var(--panel-2);
}
.muted {
  color: var(--muted);
}
</style>
