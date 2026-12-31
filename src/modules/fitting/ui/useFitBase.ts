import { useI18n } from 'vue-i18n';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useSkillStore } from '@/modules/character';
import { useFittingStore } from '@/modules/fitting/store/FittingStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import { useRouter, useRoute } from 'vue-router';
import { useConditions } from '@/modules/fitting/ui/useConditions';
import { computed, ref, reactive } from 'vue';
import type { Fit as EsfFit, Violation } from '@eveshipfit/dogma-engine';
import { useFitHistory, type FitHistoryEntry } from '@/modules/fitting/ui/useFitHistory';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import type { FitViolation } from '@/modules/fitting/domain/engine/compute';
import { type LaunchLimits } from '@/modules/fitting/domain/launch';
import {
  searchRowName,
  type SdeTypeDogma,
  type FittingIndexRow,
  type SdeSearchRow,
} from '@/core/sde';
import {
  type RackKind,
  ABYSSAL_META_GROUP,
  templateAbyssalSlots,
  droneStacks,
  fighterStacks,
} from '@/modules/fitting/domain/model';
import type { FitChange } from '@/modules/fitting/domain/fitChanges';
import { isStructureCategory } from '@/modules/fitting/domain/shipFilter';
import { type BrowserTab } from '@/modules/fitting/ui/ModuleBrowser.vue';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 历史提示里最多列几项变化 */
const MAX_CHANGE_LINES = 10;

/** 标签页对应的游戏内装配（从角色装配打开，或已保存到角色） */
export interface EsiFitLink {
  characterId: number;
  fittingId: number;
  name: string;
  description: string;
  /** 打开或保存时的内容；和现在的不同就是有改动（旧数据没有，当作有改动） */
  signature?: string;
}

export interface FitTab {
  id: string;
  name: string;
  fit: EsfFit;
  history: { entries: FitHistoryEntry[]; index: number };
  savedId?: string;
  esi?: EsiFitLink;
  activeDrones: Record<string, number>;
  activeFighters: Record<number, number>;
  boosterSideEffectIDs: Record<number, number[]>;
}

export type BayKey = 'cargo' | 'drones' | 'fighters' | 'implants' | 'boosters';

export function useFitBase() {
  const CURRENT_KEY = 'fitting-current';
  const TABS_KEY = 'fitting-tabs-v1';

  const EMPTY_SHIP = 0; // 未选择舰船：不默认裂谷级

  const i18n = useI18n();
  const langStore = useLanguageStore();
  const skillStore = useSkillStore();
  const fittingStore = useFittingStore();
  const marketStore = useMarketStore();
  const router = useRouter();
  const route = useRoute();
  const conditions = useConditions();
  const reactiveAdapt = conditions.reactiveAdapt;
  /** 官方名称用的语言；数字、说明文字用 uiLang */
  const lang = computed(() => langStore.getNameLang());
  const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

  const fit = ref<EsfFit>({ ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit);
  const history = useFitHistory(fit.value);

  const tabs = ref<FitTab[]>([]);
  const activeTabId = ref<string>();
  const activeTab = computed(() => tabs.value.find((tab) => tab.id === activeTabId.value));
  const hasShip = computed(() => fit.value.ship.type_id > 0);
  const fitName = ref(i18n.t('fitting.window.newFit'));
  const activeId = ref<string>();
  const stats = ref<FitStats>();
  const violations = ref<FitViolation[]>([]);
  /** 引擎给出的放出限制；和 stats 一样只对算出它的那艘船有效 */
  const launchLimits = ref<LaunchLimits>();
  const calcError = ref<string>();
  const notice = ref<string>();
  const shipDogma = ref<SdeTypeDogma>();
  const shipCapacity = ref(0);
  const selected = ref<{ kind: RackKind; index: number }[]>([]);
  /** 点了空槽后，下一件装备装到这里；`selected` 只是菜单操作的对象，界面上没有选中状态 */
  const targetSlot = ref<{ kind: RackKind; index: number }>();
  const primarySelected = computed(() => targetSlot.value);
  const selectedDogma = ref<SdeTypeDogma>();
  const requestedTab = ref<BrowserTab>();
  const slotFilter = ref<RackKind>();
  /**
   * 临时改过等级的技能，按标签页分开。只留在内存里：不写进装配、历史和保存的数据，
   * 也不动角色和技能设置。
   */
  const tempSkillsByTab = ref<Record<string, Record<number, number>>>({});
  keepOnBack('fit.tempSkills', tempSkillsByTab);
  const tempSkills = computed(() => tempSkillsByTab.value[activeTabId.value ?? ''] ?? {});
  /** 计算实际用的技能等级 */
  const skills = computed(() => ({ ...skillStore.skills, ...tempSkills.value }));
  const setTempSkills = (next: Record<number, number>) => {
    tempSkillsByTab.value = { ...tempSkillsByTab.value, [activeTabId.value ?? '']: next };
  };
  /** 临时改一个技能；改回原来的等级就是还原 */
  const setTempSkill = (typeID: number, level: number) => {
    const next = { ...tempSkills.value };
    if (level === (skillStore.skills[typeID] ?? 0)) {
      delete next[typeID];
    } else {
      next[typeID] = level;
    }
    setTempSkills(next);
  };
  const resetTempSkills = () => setTempSkills({});
  const showHistory = ref(false);
  const showSnapshot = ref(false);
  const snapshotName = ref('');
  /** 隐形装置（groupID 330）——开隐身会关闭其它装备，隐身期间其它装备不能开启 */
  const cloakTypes = ref<Set<number>>(new Set());
  const indexByType = ref<Map<number, FittingIndexRow>>(new Map());
  const isStructureType = (typeID: number): boolean =>
    isStructureCategory(indexByType.value.get(typeID)?.[1]);
  /** 当前装配的是 Upwell 建筑：有服务槽，没有植入体、增效剂和无人机，也不能移动 */
  const isStructure = computed(() => isStructureType(fit.value.ship.type_id));
  /** 深渊装备（元组 15）的 typeID；没有随机属性值的不参与计算，槽位上标记为无效 */
  const abyssalTypes = computed(
    () =>
      new Set(
        [...indexByType.value.values()]
          .filter((row) => row[3] === ABYSSAL_META_GROUP)
          .map((row) => row[0]),
      ),
  );
  const invalidSlots = computed(() => templateAbyssalSlots(fit.value, abyssalTypes.value));
  const variants = ref<{ typeID: number; name: string; meta: number; metaLevel?: number }[]>([]);
  const similar = ref<
    { typeID: number; name: string; meta: number; metaLevel?: number; group: string }[]
  >([]);

  const engineStatus = ref<'loading' | 'ready' | 'error'>('loading');
  const engineStage = ref<'engine' | 'data' | 'init'>('engine');
  const engineProgress = ref(0);
  const engineError = ref<string>();

  const showBrowser = ref(false);
  const bayPopup = ref<BayKey>();
  const viewMode = ref<'ring' | 'list'>('ring');
  const showImport = ref(false);
  const showExport = ref(false);
  const importFormat = ref<'auto' | 'eft' | 'dna' | 'xml' | 'esi' | 'esf' | 'item'>('auto');
  const importText = ref('');
  const importError = ref<string>();

  const menu = reactive({ show: false, x: 0, y: 0, kind: 'high' as RackKind, index: 0 });

  /* ---------- 响应式布局：≥1100 三栏，768–1099 两栏（左栏变抽屉），<768 单栏 ---------- */
  const mode = ref<'desktop' | 'tablet' | 'mobile'>('desktop');
  let queries: MediaQueryList[] = [];
  const updateMode = () => {
    mode.value = window.matchMedia('(min-width: 1100px)').matches
      ? 'desktop'
      : window.matchMedia('(min-width: 768px)').matches
        ? 'tablet'
        : 'mobile';
  };
  const bindViewport = () => {
    updateMode();
    queries = ['(min-width: 1100px)', '(min-width: 768px)'].map((query) =>
      window.matchMedia(query),
    );
    queries.forEach((query) => query.addEventListener('change', updateMode));
  };
  const unbindViewport = () => {
    queries.forEach((query) => query.removeEventListener('change', updateMode));
  };

  /* ---------- 名称 ---------- */
  let searchRows = new Map<number, SdeSearchRow>();
  const nameTick = ref(0);
  const setSearchRows = (rows: Map<number, SdeSearchRow>) => {
    searchRows = rows;
    nameTick.value++;
  };

  const typeName = (typeID: number): string => {
    void nameTick.value;
    const row = searchRows.get(typeID);
    if (!row) {
      return String(typeID);
    }
    return searchRowName(row, lang.value) || String(typeID);
  };

  const englishName = (typeID: number): string => searchRows.get(typeID)?.[1] || String(typeID);

  /** 给圆环用的 typeID → 名称表（随语言和名称加载刷新） */
  const names = computed(() => {
    void nameTick.value;
    const map = new Map<number, string>();
    for (const item of fit.value.items) {
      map.set(item.type_id, typeName(item.type_id));
      if (item.mutation) {
        map.set(item.mutation.base, typeName(item.mutation.base));
      }
      if (item.charge) {
        map.set(item.charge.type_id, typeName(item.charge.type_id));
      }
    }
    return map;
  });

  /* ---------- 槽位数量 ---------- */
  const attrOf = (dogma: SdeTypeDogma | undefined, id: number): number =>
    dogma?.dogmaAttributes.find((entry) => entry.attributeID === id)?.value ?? 0;

  /* ---------- 无人机 ---------- */
  const drones = computed(() => droneStacks(fit.value));
  const fighters = computed(() => fighterStacks(fit.value));
  /** 某个增效剂打开的副作用：用户没动过时沿用装配自带的（ESF 链接可以带副作用） */
  const boosterSideEffects = (typeID: number): number[] =>
    conditions.boosterSideEffectIDs.value[typeID] ??
    fit.value.items.find((item) => item.slot.type === 'booster' && item.type_id === typeID)
      ?.booster_side_effects ??
    [];

  const flash = (text: string) => {
    notice.value = text;
    window.setTimeout(() => {
      if (notice.value === text) {
        notice.value = undefined;
      }
    }, 2500);
  };

  /* ---------- 历史记录的名称 ---------- */
  /** 历史里存的是固定的英文动作名，显示时翻译；手动快照是用户起的名字，原样显示 */
  const historyLabel = (entry: Pick<FitHistoryEntry, 'label' | 'snapshot' | 'name'>): string => {
    if (entry.snapshot && entry.name) {
      return entry.name;
    }
    const key = `fitting.historyLabels.${entry.label.replace(/ (\w)/g, (_, letter: string) => letter.toUpperCase())}`;
    return !entry.snapshot && i18n.te(key) ? i18n.t(key) : entry.label;
  };

  /** 这一步具体改了什么，一项一行 */
  const changeLines = (changes: FitChange[] = []): string[] => {
    const text = (key: string, values: Record<string, unknown> = {}) =>
      i18n.t(`fitting.historyChanges.${key}`, values);
    const lines = changes.map((change): string => {
      if (change.kind === 'groups' || change.kind === 'conditions') {
        return text(change.kind);
      }
      const times = 'count' in change && change.count > 1 ? ` ×${change.count}` : '';
      const name = typeName(change.typeID) + times;
      switch (change.kind) {
        case 'add':
        case 'remove': {
          const line = `${change.kind === 'add' ? '+' : '−'} ${name}`;
          return change.bay
            ? text('inBay', { change: line, bay: i18n.t(`fitting.window.dock.${change.bay}`) })
            : line;
        }
        case 'charge': {
          const charge = (typeID?: number) => (typeID ? typeName(typeID) : text('noCharge'));
          return text('changed', { name, from: charge(change.from), to: charge(change.to) });
        }
        case 'state': {
          const state = (value: string) => i18n.t(`fitting.editor.state.${value}`);
          return text('changed', { name, from: state(change.from), to: state(change.to) });
        }
        default:
          return text(change.kind, { name });
      }
    });
    return lines.length > MAX_CHANGE_LINES
      ? [
          ...lines.slice(0, MAX_CHANGE_LINES),
          text('more', { count: lines.length - MAX_CHANGE_LINES }),
        ]
      : lines;
  };

  /* ---------- 校验提示 ---------- */
  const violationText = (violation: Violation): string => {
    const rule = violation.rule;
    const key = `fitting.editor.rules.${rule.type}`;
    return i18n.te(key) ? i18n.t(key) : rule.type;
  };
  return {
    CURRENT_KEY,
    TABS_KEY,
    EMPTY_SHIP,
    i18n,
    skillStore,
    skills,
    tempSkills,
    setTempSkill,
    resetTempSkills,
    fittingStore,
    marketStore,
    router,
    route,
    conditions,
    reactiveAdapt,
    lang,
    uiLang,
    fit,
    history,
    tabs,
    activeTabId,
    activeTab,
    hasShip,
    fitName,
    activeId,
    stats,
    violations,
    launchLimits,
    calcError,
    notice,
    shipDogma,
    shipCapacity,
    selected,
    primarySelected,
    targetSlot,
    selectedDogma,
    requestedTab,
    slotFilter,
    showHistory,
    showSnapshot,
    snapshotName,
    cloakTypes,
    indexByType,
    isStructureType,
    isStructure,
    abyssalTypes,
    invalidSlots,
    variants,
    similar,
    engineStatus,
    engineStage,
    engineProgress,
    engineError,
    showBrowser,
    bayPopup,
    viewMode,
    showImport,
    showExport,
    importFormat,
    importText,
    importError,
    menu,
    mode,
    bindViewport,
    unbindViewport,
    nameTick,
    setSearchRows,
    typeName,
    englishName,
    names,
    attrOf,
    drones,
    fighters,
    boosterSideEffects,
    flash,
    historyLabel,
    changeLines,
    violationText,
  };
}
