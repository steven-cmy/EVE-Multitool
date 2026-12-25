<template>
  <n-dropdown
    trigger="manual"
    placement="bottom-start"
    size="small"
    :show="show"
    :x="at.x"
    :y="at.y"
    :options="options"
    @select="onSelect"
    @clickoutside="show = false"
  />
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue';

/** 地图的右键菜单：标题（点中的东西）加几项操作；'line' 是分隔线 */
export interface MapMenuItem {
  label: string;
  run: () => void;
}

const show = ref(false);
const at = ref({ x: 0, y: 0 });
const title = ref('');
type Entry = MapMenuItem | 'line';
const items = shallowRef<Entry[]>([]);
const options = computed(() => [
  ...(title.value
    ? [
        { key: 'title', label: title.value, disabled: true },
        { key: 'line', type: 'divider' },
      ]
    : []),
  ...items.value.map((item, key) =>
    item === 'line' ? { key: `line-${key}`, type: 'divider' } : { key, label: item.label },
  ),
]);

const open = async (page: { x: number; y: number }, name: string, list: Entry[]) => {
  // 已经开着时先关掉，不然位置不更新
  show.value = false;
  await nextTick();
  at.value = page;
  title.value = name;
  items.value = list;
  show.value = true;
};
/** 关掉；本来开着时返回 true */
const close = () => {
  const was = show.value;
  show.value = false;
  return was;
};
const onSelect = (key: string | number) => {
  show.value = false;
  const item = items.value[Number(key)];
  if (item && item !== 'line') item.run();
};
defineExpose({ open, close });
</script>
