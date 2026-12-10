<template>
  <span class="raw-wrap">
  <button
    type="button"
    class="raw-trigger"
    :title="i18n.t('types.attributes.raw')"
    :aria-label="i18n.t('types.attributes.raw')"
    @click="open"
  >
    <n-icon size="16"><Braces /></n-icon>
  </button>

  <n-modal
    v-model:show="visible"
    preset="card"
    :title="i18n.t('types.attributes.raw')"
    class="raw-modal"
    :style="{ width: 'min(720px, calc(100vw - 32px))' }"
    content-style="max-height: min(70vh, 640px); overflow: auto;"
    :segmented="{ content: true }"
  >
    <n-spin v-if="loading" size="small" />
    <template v-else>
      <div v-if="type" class="raw-ids">
        <span class="chip">{{ i18n.t('types.chip.type', { id: type.typeID }) }}</span>
        <span v-if="type.groupID" class="chip">{{ i18n.t('types.chip.group', { id: type.groupID }) }}</span>
        <span v-if="type.marketGroupID" class="chip">
          {{ i18n.t('types.chip.market', { id: type.marketGroupID }) }}
        </span>
      </div>
      <pre class="raw-block">{{ JSON.stringify(type, null, 2) }}</pre>
      <hr />
      <pre class="raw-block">{{ JSON.stringify(dogma, null, 2) }}</pre>
      <hr />
      <pre class="raw-block">{{ JSON.stringify(bonus, null, 2) }}</pre>
    </template>
  </n-modal>
  </span>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Braces } from '@vicons/tabler';
import { getTypeBonus, getTypeDogma, type SdeType, type SdeTypeBonus, type SdeTypeDogma } from '@/core/sde';

/** 页面右上角不显眼的小按钮；点开弹窗才去取 dogma / 加成原始数据 */
const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const visible = ref(false);
const loading = ref(false);
const dogma = ref<SdeTypeDogma>();
const bonus = ref<SdeTypeBonus>();

const open = async () => {
  visible.value = true;
  if (!props.type || dogma.value || bonus.value) return;
  loading.value = true;
  try {
    [dogma.value, bonus.value] = await Promise.all([
      getTypeDogma(props.type.typeID),
      getTypeBonus(props.type.typeID),
    ]);
  } catch (error) {
    console.error('SDE raw data query failed:', error);
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.type?.typeID,
  () => {
    dogma.value = undefined;
    bonus.value = undefined;
  },
);
</script>

<style scoped>
.raw-wrap {
  flex: none;
}

.raw-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  opacity: 0.6;
  cursor: pointer;
}

.raw-trigger:hover,
.raw-trigger:focus-visible {
  opacity: 1;
  color: var(--accent);
  border-color: var(--line-soft);
}

.raw-modal {
  width: min(720px, calc(100vw - 32px));
  max-width: 100%;
}

.raw-ids {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin-bottom: var(--s3);
}

.raw-modal .raw-block {
  max-height: none;
  overflow: auto;
}
</style>
