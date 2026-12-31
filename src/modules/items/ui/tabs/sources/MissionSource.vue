<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { pickLocale, type SdeType } from '@/core/sde';
import { npcEntityName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import {
  loadMissionRewards,
  missionRewardsOf,
  type MissionRewardsFile,
  type MissionVariant,
} from '@/modules/items/domain/missionRewards';
import { formatQuantity } from '@/shared/price/format';
import FinePrint from '@/shared/ui/FinePrint.vue';
import TabError from '../TabError.vue';

/** 任务奖励：能点开副本页或史诗任务页的给链接，都没有的只写名字 */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();

const { t, locale } = useI18n();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());

const file = shallowRef<MissionRewardsFile>();
const error = ref<string>();
const load = async () => {
  error.value = undefined;
  try {
    file.value = await loadMissionRewards();
  } catch (reason) {
    error.value = (reason as Error).message;
  }
};
watch(() => props.type.typeID, load, { immediate: true });

const rewards = computed(() => (file.value ? missionRewardsOf(file.value, props.type.typeID) : []));

const dungeonRoute = ({ dungeon }: MissionVariant) =>
  dungeon && {
    name: 'dungeon',
    params: { id: dungeon.id },
    query: dungeon.mission ? { mission: dungeon.mission } : {},
  };
const arcRoute = ({ arc }: MissionVariant) =>
  arc && { name: 'agents-epic', params: { arc: arc.id } };
/** 势力和等级；没有写发布势力的，写副本是谁的 */
const about = ({ factionID, siteFactionID, level }: MissionVariant) =>
  [
    factionID
      ? npcEntityName(factionID, lang.value)
      : siteFactionID &&
        t('types.sources.site', { faction: npcEntityName(siteFactionID, lang.value) ?? '' }),
    level && t('types.sources.level', { level }),
  ]
    .filter(Boolean)
    .join(' · ');

const unit = (value: number, name: string) =>
  value.toLocaleString(locale.value, { style: 'unit', unit: name, unitDisplay: 'long' });
/** 例如 7 天 15 小时 */
const duration = (minutes: number) =>
  (
    [
      [Math.floor(minutes / 1440), 'day'],
      [Math.floor((minutes % 1440) / 60), 'hour'],
      [minutes % 60, 'minute'],
    ] as const
  )
    .filter(([value]) => value)
    .map(([value, name]) => unit(value, name))
    .join(' ');
</script>

<template>
  <TabError v-if="error" :message="error" @retry="load" />
  <n-spin v-else-if="!file" size="small" />
  <template v-else>
    <ul class="missions">
      <li v-for="reward in rewards" :key="reward.key" data-test="mission">
        <div class="head">
          <!-- 只有一种时链接放在名字上，有几种时各放各的 -->
          <component
            :is="
              reward.variants.length === 1 &&
              (reward.variants[0]!.dungeon || reward.variants[0]!.arc)
                ? RouterLink
                : 'span'
            "
            :to="dungeonRoute(reward.variants[0]!) ?? arcRoute(reward.variants[0]!)"
            class="name"
            >{{ pickLocale(reward.name, lang) }}</component
          >
          <span class="num count">× {{ formatQuantity(reward.count, locale) }}</span>
        </div>
        <p v-if="reward.minutes !== undefined" class="muted">
          {{
            reward.minutes
              ? $t('types.sources.bonusWithin', { time: duration(reward.minutes) })
              : $t('types.sources.bonus')
          }}
        </p>
        <ul class="variants muted">
          <li v-for="(variant, index) in reward.variants" :key="index">
            <RouterLink
              v-if="reward.variants.length > 1 && variant.dungeon"
              :to="dungeonRoute(variant)!"
              >{{ about(variant) || pickLocale(reward.name, lang) }}</RouterLink
            >
            <span v-else>{{ about(variant) }}</span>
            <RouterLink v-if="variant.arc" :to="arcRoute(variant)!">{{
              $t('types.sources.arc', { name: pickLocale(variant.arc.name, lang) })
            }}</RouterLink>
          </li>
        </ul>
      </li>
    </ul>
    <FinePrint>{{ $t('types.sources.missionNote') }}</FinePrint>
    <FinePrint v-if="blueprint">{{ $t('types.sources.missionBlueprint') }}</FinePrint>
  </template>
</template>

<style scoped>
.muted {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.missions > li {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s3) 0;
  border-top: 1px solid var(--line);
}
.head {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
}
.count {
  flex: none;
}
.variants li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s4);
}
</style>
