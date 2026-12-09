<template>
  <div class="mining-characters">
    <n-button size="tiny" :loading="busy" @click="add('all5')">+ {{ $t('plan.profiles.all5') }}</n-button>
    <n-button size="tiny" :loading="busy" @click="add('all0')">+ {{ $t('plan.profiles.all0') }}</n-button>
    <n-popconfirm v-if="selected && isOwnCharacter(selected)" @positive-click="remove">
      <template #trigger>
        <n-button size="tiny" quaternary type="error">{{ $t('mining.character.delete') }}</n-button>
      </template>
      {{ $t('mining.character.deleteConfirm', { name: selected.name }) }}
    </n-popconfirm>
  </div>
</template>

<script setup lang="ts">
import { ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useProfileStore } from '@/stores/ProfileStore';
import type { CharacterProfile } from '@/tools/industry/plan/types';
import { isOwnCharacter, presetCharacter, type PresetKind } from '@/tools/mining/characters';

const props = defineProps({
  selected: { type: Object as PropType<CharacterProfile | undefined>, default: undefined },
});
const emit = defineEmits<{ added: [id: string]; removed: [] }>();

const i18n = useI18n();
const profiles = useProfileStore();
const busy = ref(false);

const add = async (preset: PresetKind) => {
  // 上一个还没写完时不接受下一次点击，否则编号会重复
  if (busy.value) return;
  busy.value = true;
  try {
    const profile = presetCharacter(preset, i18n.t(`plan.profiles.${preset}`), profiles.characters);
    await profiles.upsert('character', profile);
    emit('added', profile.id);
  } finally {
    busy.value = false;
  }
};

const remove = async () => {
  const target = props.selected;
  if (!target || !isOwnCharacter(target)) return;
  await profiles.remove('character', target.id);
  emit('removed');
};
</script>

<style scoped>
.mining-characters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
