<template>
  <div class="editor">
    <p class="hint">{{ $t('overview.option.hint') }}</p>
    <fieldset v-for="group in OPTION_GROUPS" :key="group.id">
      <legend>{{ $t(`overview.option.group.${group.id}`) }}</legend>
      <div
        v-for="key in group.keys"
        :key="key"
        class="option"
        :class="{ sub: isRangeCategory(key) }"
      >
        <n-checkbox
          :checked="optionOn(profile, key)"
          :disabled="isRangeCategory(key) && !optionOn(profile, 'showInTargetRange')"
          @update:checked="(on: boolean) => edit((draft) => setOption(draft, key, on))"
          >{{ $t(`overview.option.${key}`) }}</n-checkbox
        >
        <span v-if="te(`overview.option.about.${key}`)" class="hint">{{
          $t(`overview.option.about.${key}`)
        }}</span>
      </div>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  isRangeCategory,
  OPTION_GROUPS,
  optionOn,
  setOption,
} from '@/modules/overview/domain/options';
import type { OverviewProfile } from '@/modules/overview/domain/profile';
import type { Edit } from './useEditor';

/** 总览文件末尾的零散开关：锁定线、伤害来源、装备连线、距离标记等 */
defineProps<{ profile: OverviewProfile; edit: Edit }>();
const { te } = useI18n();
</script>

<style scoped>
.editor {
  display: grid;
  gap: var(--s5);
}
fieldset {
  display: grid;
  gap: var(--s3);
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: var(--s3);
  padding: 0;
  font-weight: 700;
}
.option {
  display: grid;
}
.option .hint,
.sub {
  padding-left: 24px;
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
