<script setup lang="ts">
/**
 * 非制造活动（研究 / 复制 / 发明 / 逆向 / 反应）共用的示意图舞台：
 * 就是制造用的那个 IndustrySchematic（任务环、材料行、产出面板、底部活动栏），
 * 这里只接上设施、活动切换和跳转，各面板只传自己的输入输出、材料、时间和费用。
 */
import { computed, nextTick, toRef, type Ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { systemRowName, type BlueprintActivity, type SdeBlueprintSkill, type SdeSystemSearchRow } from '@/core/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { emit as emitEvent } from '@/core/events/bus';
import { STRUCTURE_TYPE_IDS } from '@/modules/industry/domain/constants';
import { useInventionSource } from '@/modules/industry/store/useInventionSource';
import { activityLocation, availableActivities, type ManufactureCarry } from '@/modules/industry/domain/activities';
import type { BlueprintNeed } from '@/modules/industry/domain/readiness';
import { useJobReadiness, type ReadinessRequest, type ReadinessSkillApi } from '@/modules/industry/store/useJobReadiness';
import IndustrySchematic, { type SchematicOutcome, type SchematicRow } from './IndustrySchematic.vue';
import ReadinessBar from './schematic/ReadinessBar.vue';
import type { ActivityKey } from './IndustryActivityBar.vue';

// 布尔属性不传时 Vue 会当成 false：ME / 流程 / TE 条默认要显示，所以显式给默认值 true
const props = withDefaults(defineProps<{
  /** 当前活动在活动栏上的按钮：研究按 kind 是 me / te */
  activity: ActivityKey;
  /** 图纸类工具的设置（useBlueprintSetup）或反应的设置（useReactionSetup）：这里只读设施、星系和技能来源 */
  api: ReadinessSkillApi & { setup: { structure: string }; systemRow: Ref<SdeSystemSearchRow | undefined>; profile: Ref<{ name: string } | undefined> };
  title: string;
  blueprintTypeID?: number;
  /** 当前蓝图的活动表：决定活动栏上哪些按钮可点（没有蓝图时都可点） */
  activities?: Partial<Record<BlueprintActivity, { products?: { typeID: number }[] } | undefined>>;
  /** 带到别的活动的 ME / TE（研究取目标值，复制取蓝图值） */
  carryMe?: number;
  carryTe?: number;
  /** 去制造时带什么（产物、ME / TE、流程数、是否副本）；不写就是当前蓝图自己的产物 */
  manufacture?: ManufactureCarry;
  /** 环内两个标签：默认“最大流程数 / 任务流程数”，研究改成等级 */
  maxRunsLabel?: string;
  runsLabel?: string;
  rows: SchematicRow[];
  product: { typeID?: number; name: string; quantity: number; unitPrice?: number; volume?: number };
  outcomes?: SchematicOutcome[];
  outcomeIndex?: number;
  probability?: number;
  outcomeRuns?: number;
  outcomeMe?: number;
  outcomeTe?: number;
  outcomeStats?: boolean;
  outcomeFromMe?: number;
  outcomeFromTe?: number;
  outcomeRunsLabel?: string;
  outcomeExtra?: { label: string; cost?: number; value?: string }[];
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
  /** 这个活动要求的技能；undefined = 还没选蓝图，不判断开工条件 */
  requiredSkills?: readonly SdeBlueprintSkill[];
  /** 设施不能做这个活动的原因（例如高安不能反应） */
  blocked?: string;
}>(), { outcomeStats: true });
const emit = defineEmits<{
  'update:runs': [value: number];
  'update:me': [value: number];
  'update:te': [value: number];
  'select-outcome': [index: number];
  /** 点了示意图上的可选槽位（例如解码器） */
  'pick-slot': [payload: { rowKey: string; action: string }];
  start: [];
}>();
const i18n = useI18n();
const router = useRouter();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');

const inventionSource = useInventionSource(toRef(props, 'blueprintTypeID'));
const available = computed<Record<ActivityKey, boolean>>(() => availableActivities(props.activities, inventionSource.value));
const family = (key: ActivityKey) => (key === 'me' || key === 'te' ? 'research' : key);
const goActivity = (next: ActivityKey) => {
  // 同一类活动之间切换（材料 ↔ 时间研究）不带 ME / TE：面板里已经有用户填的值
  const sameFamily = family(next) === family(props.activity);
  const carry =
    props.activities && props.blueprintTypeID
      ? {
          blueprintTypeID: props.blueprintTypeID,
          activities: props.activities,
          manufacture: props.manufacture,
          me: sameFamily ? undefined : props.carryMe,
          te: sameFamily ? undefined : props.carryTe,
          inventionSource: inventionSource.value,
        }
      : undefined;
  if (next === 'me') void router.push(activityLocation('research', carry, 'material'));
  else if (next === 'te') void router.push(activityLocation('research', carry, 'time'));
  else void router.push(activityLocation(next, carry));
};
const onAppraise = (items: { typeID?: number; name: string; quantity: number }[]) => {
  if (items.length === 0) return;
  emitEvent('items:appraise', { items });
};
const scrollTo = (selector: string) => document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
/** 设施设置是面板里最后一个折叠项：折叠着的先展开，再滚到它 */
const openFacilities = async () => {
  const items = document.querySelectorAll<HTMLElement>('.activity-panel .n-collapse-item');
  const setup = items[items.length - 1];
  if (!setup) return;
  if (!setup.classList.contains('n-collapse-item--active')) setup.querySelector<HTMLElement>('.n-collapse-item__header-main')?.click();
  await nextTick();
  setup.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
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
// 研究和复制要原版，发明耗拷贝，反应两种都行；逆向用的是遗物（按材料判断）
const BLUEPRINT_NEED: Partial<Record<ActivityKey, BlueprintNeed>> = { me: 'original', te: 'original', copying: 'original', invention: 'copy', reaction: 'any' };
const request = computed<ReadinessRequest | undefined>(() => {
  if (!props.requiredSkills || !props.blueprintTypeID) return undefined;
  const need = BLUEPRINT_NEED[props.activity];
  return {
    skills: props.requiredSkills,
    blueprint: need ? { typeID: props.blueprintTypeID, need, runs: need === 'any' ? (props.runs ?? 1) : 1 } : undefined,
    pool: props.activity === 'reaction' ? 'reaction' : 'science',
    // 同一张原版的 ME 和 TE 只能先后研究，同时只占一个槽位
    jobs: props.activity === 'me' || props.activity === 'te' ? 1 : Math.max(1, props.jobsUsed ?? 1),
    blocked: props.blocked,
  };
});
const readiness = useJobReadiness(props.api, request);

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
      :max-runs-label="maxRunsLabel ?? i18n.t('industry.maxRuns')"
      :runs-label="runsLabel"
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
      :outcome-from-me="outcomeFromMe"
      :outcome-from-te="outcomeFromTe"
      :outcome-runs-label="outcomeRunsLabel"
      :outcome-extra="outcomeExtra"
      :duration-text="durationText"
      :cost="cost"
      :available="available"
      :jobs-used="jobsUsed"
      :jobs-max="jobsMax"
      :system-name="systemLabel || undefined"
      :payer-label="payerLabel"
      :can-start="canStart"
      :readiness="readiness"
      @open-facilities="openFacilities"
      @open-blueprints="openBlueprints"
      @start="emit('start')"
      @update:runs="(value: number) => emit('update:runs', value)"
      @update:me="(value: number) => emit('update:me', value)"
      @update:te="(value: number) => emit('update:te', value)"
      @select-outcome="(index: number) => emit('select-outcome', index)"
      @pick-tile="(payload: { rowKey: string; action: string }) => emit('pick-slot', payload)"
      @select-activity="goActivity"
      @appraise="onAppraise"
    />
  </div>
  <ReadinessBar :rows="rows" :readiness="readiness" />
</template>

<style scoped>
/* 窄屏：示意图缩得看不清，面板里的表单和统计已经包含同样的信息，所以和制造页一样隐藏 */
@media (max-width: 720px) {
  .activity-stage {
    display: none;
  }
}
</style>
