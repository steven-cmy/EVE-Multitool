<template>
  <!-- 列表模式和手机上的量子核心：和其他槽位分组同样的样子，点一下装上或取下 -->
  <div class="core-row">
    <div class="core-title">
      <span>{{ t('fitting.structure.core') }}</span>
      <span class="num">{{ core.installed ? 1 : 0 }}/1</span>
    </div>
    <button
      type="button"
      class="core-slot"
      :class="{ 'is-empty': !core.installed }"
      :aria-pressed="core.installed"
      v-tip="t(core.installed ? 'fitting.structure.coreRemove' : 'fitting.structure.coreInstall')"
      @click="emit('toggle')"
    >
      <TypeImage v-if="core.installed" :typeid="core.typeID" class="core-icon" />
      <span>{{ core.installed ? core.name : t('fitting.structure.coreEmpty') }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { useI18n } from 'vue-i18n';
import type { StructureCore } from '@/modules/fitting/ui/useFitCore';
import TypeImage from '@/shared/type/TypeImage.vue';

defineProps<{ core: StructureCore }>();
const emit = defineEmits<{ toggle: [] }>();
const { t } = useI18n();
</script>

<style scoped>
.core-row {
  border: 1px solid var(--line);
  font-size: 12px;
}

.core-title {
  display: flex;
  justify-content: space-between;
  padding: 2px 6px;
  font-weight: 600;
}

.core-slot {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 24px;
  padding: 2px 6px 2px 30px;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.core-slot:hover,
.core-slot:focus-visible {
  background: var(--panel-inset);
}

.core-slot.is-empty {
  color: var(--text-dim, #7f8b92);
}

.core-icon {
  width: 18px;
  height: 18px;
}
</style>
