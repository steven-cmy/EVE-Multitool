<template>
  <span v-if="showId || unpublished" class="type-id-tag"
    ><sup v-if="showId" class="type-id-number num">{{ typeId }}</sup
    ><n-icon
      v-if="unpublished"
      class="type-id-unpublished"
      role="img"
      v-tip="i18n.t('types.unpublished')"
      :aria-label="i18n.t('types.unpublished')"
      ><EyeOff /></n-icon
  ></span>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { EyeOff } from '@vicons/tabler';
import { getSearchRowMap } from '@/core/sde';

/**
 * 跟在物品名后面的小标记：未发布的物品加一个划线眼睛；
 * `showId` 再加 typeID 角标，只给详情页标题处的主条目用。
 * 没给 `published` 时查搜索索引（只收已发布物品）；索引取不到就不显示眼睛。
 */
const props = withDefaults(defineProps<{ typeId: number; published?: boolean; showId?: boolean }>(), {
  published: undefined,
});

const i18n = useI18n();
const unpublished = ref(false);

watch(
  () => [props.typeId, props.published] as const,
  async ([typeId, published]) => {
    unpublished.value = published === false;
    if (published !== undefined) return;
    const rows = await getSearchRowMap().catch(() => undefined);
    if (rows && typeId === props.typeId && props.published === undefined) {
      unpublished.value = !rows.has(typeId);
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.type-id-tag {
  display: inline-block;
  margin-left: 0.3em;
  white-space: nowrap;
}

.type-id-number {
  color: var(--muted);
  font-size: 0.65rem;
  font-weight: 400;
  letter-spacing: 0;
  line-height: 0;
}

.type-id-unpublished {
  margin-left: 0.3em;
  color: var(--warn);
  font-size: 1em;
  vertical-align: -0.125em;
}
</style>
