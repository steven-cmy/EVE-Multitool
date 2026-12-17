import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { computed, ref } from 'vue';
import {
  parseUtcTime,
  parseKillInput,
  type DiscoverResult,
} from '@/modules/battle-report/domain/discover';
import { utcToPickerValue, pickerValueToUtc } from '@/modules/battle-report/domain/pickerTime';
import {
  type BattleExpansion,
  type OperationExpansion,
} from '@/modules/battle-report/domain/track';
import { type BattleLevel, type BattleUnit } from '@/modules/battle-report/domain/analysis';
import { type PartyKey } from '@/modules/battle-report/domain/sides';
import { type SdeSystemSearchRow } from '@/core/industry';
import { type ShipTech } from '@/modules/battle-report/domain/shipTech';
import { type BattleEdits, emptyEdits } from '@/modules/battle-report/domain/battleEdits';

export interface DiscoverTarget {
  systemID: number;
  atMs: number;
  focusKillID?: number;
}

export function useBrBase() {
  const i18n = useI18n();
  const route = useRoute();
  const router = useRouter();
  const langStore = useLanguageStore();
  const lang = computed(() => langStore.getShortLocale() ?? 'en');

  const mode = ref<'kill' | 'system' | 'campaign'>('kill');
  const partyText = ref('');
  const opponentText = ref('');
  const rangeNote = ref('');

  /** 日期时间选择控件：值是毫秒时间戳，界面显示 UTC 的墙上时间 */
  const rangeValue = computed<[number, number] | null>({
    get() {
      const from = parseUtcTime(fromText.value);
      const to = parseUtcTime(toText.value);
      return from !== undefined && to !== undefined
        ? ([utcToPickerValue(from), utcToPickerValue(to)] as [number, number])
        : null;
    },
    set(value: [number, number] | null) {
      if (!value) {
        fromText.value = '';
        toText.value = '';
        return;
      }
      fromText.value = formatUtc(pickerValueToUtc(value[0]));
      toText.value = formatUtc(pickerValueToUtc(value[1]));
    },
  });
  const RANGE_MANY = 1500;
  const killText = ref('');
  /** 追加的源击杀：把它们所在的战斗一起合并进来 */
  const extraKillText = ref('');
  const extraKills = ref<number[]>([]);
  const addExtraKill = () => {
    const id = parseKillInput(extraKillText.value);
    if (!id) {
      error.value = i18n.t('br.errors.badKill');
      return;
    }
    const primary = parseKillInput(killText.value);
    if (id !== primary && !extraKills.value.includes(id))
      extraKills.value = [...extraKills.value, id];
    extraKillText.value = '';
  };
  const removeExtraKill = (id: number) => {
    extraKills.value = extraKills.value.filter((value) => value !== id);
  };
  const systemIDs = ref<number[]>([]);
  const fromText = ref('');
  const toText = ref('');
  /** "星系与时间区间"的汇总：区间里的全部击杀合成一个单元，不做追击 */
  const rangeExpansion = ref<BattleExpansion | null>(null);
  const loading = ref(false);
  const error = ref('');

  const result = ref<DiscoverResult | null>(null);
  /** 按击杀查默认看整场战斗；"按系统与时间"附加模式从遭遇开始 */
  const level = ref<BattleLevel>('battle');
  const ourSideId = ref('side-1');
  const opExpansion = ref<OperationExpansion | null>(null);
  const opKey = ref('');
  /** 战斗层的起点：用户在遭遇层选中的那个遭遇 */
  const seedEngagementId = ref<number | undefined>();
  const expansion = ref<BattleExpansion | null>(null);
  const expansionSeed = ref<number | undefined>();
  const expanding = ref(false);
  const expandError = ref('');
  /** 手动调整过的归属，按 层级:单元 保存 */
  const manual = ref(new Map<string, Map<PartyKey, string>>());
  /** 手动合并/拆开战斗的调整（写进链接的 bm/bs） */
  const battleEdits = ref<BattleEdits>(emptyEdits());
  /** 「可能是同一趟行动」查到的战斗，按 ID */
  const operationPool = ref(new Map<number, BattleUnit>());
  /** 地址栏里的保存快照码；有它时链接里带 share */
  const shareCode = ref('');
  /** 打开的是别人保存的快照时，它的保存时间（秒）；0 表示不是 */
  const sharedAt = ref(0);
  const searchedSystem = ref(0);
  const selectedId = ref<number | undefined>();
  const entityNames = ref(new Map<number, string>());
  const systemRows = ref(new Map<number, SdeSystemSearchRow>());
  const shipNames = ref(new Map<number, string>());
  /** 船型 → 舰种分类（战列舰、巡洋舰……），舰队组成用 */
  const shipGroups = ref(new Map<number, { groupID: number; name: string }>());
  /** 船型 → 体积（SDE），舰队组成按它从大到小排 */
  const shipVolumes = ref(new Map<number, number>());
  /** 船型和舰种的科技等级（T2、T3、势力），来自可装配物品索引；读不到就不加角标 */
  const shipTech = ref<ShipTech>({ byType: new Map(), t2Groups: new Set() });

  const formatUtc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

  /** 从"包含的遭遇/战斗"表跳到对应那一层的对应项 */
  const pendingState: { select: number | undefined } = { select: undefined };
  const zkbState: {
    target: DiscoverTarget[] | undefined;
    /** 区间和战役模式：重新取一遍并把结果摆回页面（不需要 target） */
    refresh: (() => Promise<void>) | undefined;
    polls: number;
    /** 这次查询的补全是否已经整场重算过 */
    recomputed: boolean;
  } = {
    target: undefined,
    refresh: undefined,
    polls: 0,
    recomputed: false,
  };
  return {
    i18n,
    route,
    router,
    lang,
    mode,
    partyText,
    opponentText,
    rangeNote,
    rangeValue,
    RANGE_MANY,
    killText,
    extraKillText,
    extraKills,
    addExtraKill,
    removeExtraKill,
    systemIDs,
    fromText,
    toText,
    rangeExpansion,
    loading,
    error,
    result,
    level,
    ourSideId,
    opExpansion,
    opKey,
    seedEngagementId,
    expansion,
    expansionSeed,
    expanding,
    expandError,
    manual,
    battleEdits,
    operationPool,
    shareCode,
    sharedAt,
    searchedSystem,
    selectedId,
    entityNames,
    systemRows,
    shipNames,
    shipGroups,
    shipVolumes,
    shipTech,
    formatUtc,
    percent,
    pendingState,
    zkbState,
  };
}
