<script setup lang="ts">
/**
 * 非制造活动（研究 / 复制 / 发明 / 逆向 / 反应）共用的示意图舞台：
 * 就是制造用的那个 IndustrySchematic（任务环、材料行、产出面板、底部活动栏），
 * 这里只接上设施、活动切换和跳转，各面板只传自己的输入输出、材料、时间和费用。
 */
import { computed, type Ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { systemRowName, type BlueprintActivity, type SdeSystemSearchRow } from '@/api/industry';
import { useLanguageStore } from '@/stores/LanguageStore';
import { setPendingAppraisal } from '@/tools/appraisal/queue';
import { STRUCTURE_TYPE_IDS } from '@/tools/industry/constants';
import { activityLocation } from '@/tools/industry/activities';
import IndustrySchematic, { type SchematicOutcome, type SchematicRow } from './IndustrySchematic.vue';
import type { ActivityKey } from './IndustryActivityBar.vue';

const props = defineProps<{
  /** 当前活动在活动栏上的按钮：研究按 kind 是 me / te */
  activity: ActivityKey;
  /** 图纸类工具的设置（useBlueprintSetup）或反应的设置（useReactionSetup）：这里只读设施、星系和技能来源 */
  api: { setup: { structure: string }; systemRow: Ref<SdeSystemSearchRow | undefined>; profile: Ref<{ name: string } | undefined> };
  title: string;
  blueprintTypeID?: number;
  /** 当前蓝图的活动表：决定活动栏上哪些按钮可点（没有蓝图时都可点） */
  activities?: Partial<Record<BlueprintActivity, unknown>>;
  rows: SchematicRow[];
  product: { typeID?: number; name: string; quantity: number; unitPrice?: number; volume?: number };
  outcomes?: SchematicOutcome[];
  outcomeIndex?: number;
  probability?: number;
  outcomeRuns?: number;
  outcomeMe?: number;
  outcomeTe?: number;
  outcomeStats?: boolean;
  runs?: number;
  maxRuns?: number;
  hideRuns?: boolean;
  me?: number;
  te?: number;
  hideBonus?: boolean;
  durationText: string;
  cost?: number;
  jobsUsed?: number;
  jobsMax?: number;
  canStart?: boolean;
}>();
const emit = defineEmits<{
  'update:runs': [value: number];
  'update:me': [value: number];
  'update:te': [value: number];
  'select-outcome': [index: number];
  start: [];
}>();
const i18n = useI18n();
const router = useRouter();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');

const available = computed<Record<ActivityKey, boolean>>(() => {
  const a = props.activities;
  if (!a) return { manufacturing: true, me: true, te: true, copying: true, invention: true, reverse: true, reaction: true };
  return {
    manufacturing: Boolean(a.manufacturing),
    me: Boolean(a.research_material),
    te: Boolean(a.research_time),
    copying: Boolean(a.copying),
    invention: Boolean(a.invention),
    reverse: true,
    reaction: Boolean(a.reaction),
  };
});

const goActivity = (next: ActivityKey) => {
  const carry =
    props.activities && props.blueprintTypeID ? { blueprintTypeID: props.blueprintTypeID, activities: props.activities } : undefined;
  if (next === 'me') void router.push(activityLocation('research', carry, 'material'));
  else if (next === 'te') void router.push(activityLocation('research', carry, 'time'));
  else void router.push(activityLocation(next, carry));
};

const onAppraise = (items: { typeID?: number; name: string; quantity: number }[]) => {
  if (items.length === 0) return;
  setPendingAppraisal(items);
  void router.push({ name: 'appraisal' });
};
const scrollTo = (selector: string) => document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
const openFacilities = () => scrollTo('.activity-panel .n-collapse');
const openBlueprints = () => scrollTo('.activity-panel .bp-row');

const structure = computed(() => props.api.setup.structure);
const systemLabel = computed(() => {
  const row = props.api.systemRow.value;
  return row ? systemRowName(row, lang.value) : '';
});
const facilityLabel = computed(() => {
  const kind =
    structure.value === 'npc' ? i18n.t('industry.facilityNpc') : structure.value.charAt(0).toUpperCase() + structure.value.slice(1);
  return systemLabel.value ? `${systemLabel.value} - ${kind}` : kind;
});
// 反应用的 Athanor / Tatara 不在制造建筑表里
const STRUCTURE_RENDERS: Record<string, number | null> = { ...STRUCTURE_TYPE_IDS, athanor: 35835, tatara: 35836 };
const facilityTypeID = computed(() => STRUCTURE_RENDERS[structure.value] ?? 1529);
const payerLabel = computed(() => props.api.profile.value?.name ?? i18n.t('reprocess.manualSkills'));
</script>

<template>
  <div class="activity-stage">
    <IndustrySchematic
      :activity="activity"
      :title="title"
      :rows="rows"
      :blueprint-type-i-d="blueprintTypeID"
      :runs="runs ?? 1"
      :max-runs="maxRuns ?? 1"
      :max-runs-label="i18n.t('industry.maxRuns')"
      :me="me ?? 0"
      :te="te ?? 0"
      :hide-runs="hideRuns"
      :hide-bonus="hideBonus"
      :facility-name="facilityLabel"
      :facility-type-i-d="facilityTypeID"
      :product="{ ...product, isShip: false }"
      :outcomes="outcomes"
      :outcome-index="outcomeIndex"
      :probability="probability"
      :outcome-runs="outcomeRuns"
      :outcome-me="outcomeMe"
      :outcome-te="outcomeTe"
      :outcome-stats="outcomeStats"
      :duration-text="durationText"
      :cost="cost"
      :available="available"
      :jobs-used="jobsUsed"
      :jobs-max="jobsMax"
      :system-name="systemLabel || undefined"
      :payer-label="payerLabel"
      :can-start="canStart"
      @open-facilities="openFacilities"
      @open-blueprints="openBlueprints"
      @start="emit('start')"
      @update:runs="(value: number) => emit('update:runs', value)"
      @update:me="(value: number) => emit('update:me', value)"
      @update:te="(value: number) => emit('update:te', value)"
      @select-outcome="(index: number) => emit('select-outcome', index)"
      @select-activity="goActivity"
      @appraise="onAppraise"
    />
  </div>
</template>

<style scoped>
/* 窄屏：示意图缩得看不清，面板里的表单和统计已经包含同样的信息，所以和制造页一样隐藏 */
@media (max-width: 720px) {
  .activity-stage {
    display: none;
  }
}
</style>
