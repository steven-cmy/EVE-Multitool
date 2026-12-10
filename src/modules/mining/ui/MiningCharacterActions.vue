<template>
  <div class="mining-characters">
    <n-button size="tiny" :loading="busy" @click="add('all5')">+ {{ $t('plan.profiles.all5') }}</n-button>
    <n-button size="tiny" :loading="busy" @click="add('all0')">+ {{ $t('plan.profiles.all0') }}</n-button>
    <n-button v-if="missing.length > 0" size="tiny" :loading="importing" @click="importEsi">
      {{ $t('mining.character.importEsi', { count: missing.length }) }}
    </n-button>
    <n-popconfirm v-if="selected && isOwnCharacter(selected)" @positive-click="remove">
      <template #trigger>
        <n-button size="tiny" quaternary type="error">{{ $t('mining.character.delete') }}</n-button>
      </template>
      {{ $t('mining.character.deleteConfirm', { name: selected.name }) }}
    </n-popconfirm>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCOPE_SKILLS } from '@/core/esi/scopes';
import { useCharacterStore } from '@/modules/character/store/CharacterStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { CharacterProfile } from '@/modules/industry/domain/plan/types';
import { isOwnCharacter, presetCharacter, type PresetKind } from '@/modules/mining/domain/characters';
import { esiProfileId } from '@/shared/skillLevels';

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

// 已登录、有技能权限但还没有档案的角色：当前角色以外的要导入后才能选给矿工
const tokens = useTokenStore();
const characters = useCharacterStore();
const importing = ref(false);
const missing = computed(() =>
  tokens.characters.filter(
    (entry) =>
      entry.scopes.includes(SCOPE_SKILLS) &&
      !entry.needsLogin &&
      !profiles.characters.some((profile) => profile.id === esiProfileId(entry.id)),
  ),
);
const importEsi = async () => {
  importing.value = true;
  try {
    for (const entry of [...missing.value]) {
      await characters.load(entry.id);
      if (!characters.data[entry.id]?.skills) await characters.refresh(entry.id, 'skills');
      const skills = characters.data[entry.id]?.skills;
      if (skills) await profiles.saveFromEsi(entry.id, entry.name, skills);
    }
  } finally {
    importing.value = false;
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
