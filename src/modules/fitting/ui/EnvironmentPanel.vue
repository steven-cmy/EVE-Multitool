<template>
  <!-- 天象等环境影响 -->
  <details class="env" :open="environment.length > 0">
    <summary>
      {{ t('fitting.environment.title') }}
      <span v-if="environment.length > 0" class="env-count num">{{ environment.length }}</span>
    </summary>
    <div class="env-body">
      <div v-for="typeID in environment" :key="typeID" class="env-row">
        <span class="env-name" v-tip="names.get(typeID)">{{ names.get(typeID) }}</span>
        <button
          type="button"
          class="env-remove"
          :aria-label="t('fitting.environment.remove')"
          v-tip="t('fitting.environment.remove')"
          @click="
            emit(
              'update',
              environment.filter((id) => id !== typeID),
            )
          "
        >
          ×
        </button>
      </div>
      <n-select
        :value="null"
        :options="options"
        size="small"
        filterable
        :filter="filterByName"
        :placeholder="t('fitting.environment.add')"
        @update:value="add"
      />
      <p class="env-hint">{{ t('fitting.environment.hint') }}</p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { filterByName } from '@/shared/names/filterByName';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  ENVIRONMENT_GROUPS,
  settleEnvironments,
  type EnvironmentOption,
} from '@/modules/fitting/domain/environments';

const props = defineProps<{
  environment: number[];
  typeName: (typeID: number) => string;
}>();
const emit = defineEmits<{ update: [environment: number[]] }>();
const { t } = useI18n();

const nameOf = ({ typeID, nameID, strength }: EnvironmentOption): string => {
  const name = nameID ? t(`fitting.environment.names.${nameID}`) : props.typeName(typeID);
  return strength ? `${name} ${strength}%` : name;
};
const names = computed(
  () =>
    new Map(
      ENVIRONMENT_GROUPS.flatMap((group) =>
        group.options.map((option) => [option.typeID, nameOf(option)] as const),
      ),
    ),
);
const options = computed(() =>
  ENVIRONMENT_GROUPS.map((group) => ({
    type: 'group' as const,
    key: group.key,
    label: t(`fitting.environment.groups.${group.key}`),
    children: group.options
      .filter((option) => !props.environment.includes(option.typeID))
      .map((option) => ({ value: option.typeID, label: names.value.get(option.typeID) })),
  })),
);

const add = (typeID: number) => emit('update', settleEnvironments([...props.environment, typeID]));
</script>

<style scoped>
.env {
  background: var(--panel-sub);
}

.env summary {
  padding: 7px var(--s4);
  background: var(--panel-2);
  color: var(--text);
  font-size: var(--t-md);
  cursor: pointer;
}

.env-count {
  margin-left: var(--s2);
  color: var(--accent, #6cc5d9);
  font-size: var(--t-sm);
}

.env-body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
}

.env-row {
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--t-sm);
}

.env-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.env-remove {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-md);
  cursor: pointer;
}

.env-remove:hover {
  color: var(--text);
}

.env-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
