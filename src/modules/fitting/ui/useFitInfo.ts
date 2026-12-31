import { reactive, computed, shallowRef, watch } from 'vue';
import { getType, getTypeBonus, getTypeDogma, pickLocale, pickText } from '@/core/sde';
import { getDogmaUnits } from '@/core/sde/queries';
import { formatAttributeValue } from '@/core/sde/format';
import { getImageUrl } from '@/core/images';
import { itemsOf, overSlots, type RackKind } from '@/modules/fitting/domain/model';
import type { TraitGroup } from '@/shared/type/TraitList.vue';
import type { State } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { fixedNumber } from '@/modules/fitting/domain/gameFormat';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';

export type FitInfoDeps = Pick<
  ReturnType<typeof useFitBase>,
  'lang' | 'uiLang' | 'i18n' | 'fit' | 'stats' | 'shipDogma' | 'attrOf'
>;

export function useFitInfo(deps: FitInfoDeps) {
  const { lang, uiLang, i18n, fit, stats, shipDogma, attrOf } = deps;
  const shipInfo = reactive({
    loading: false,
    description: '',
    bonuses: [] as TraitGroup[],
  });
  /** 船型、名称语言、界面语言 → 说明；换语言后重新取 */
  const shipInfoCache = new Map<string, { description: string; bonuses: TraitGroup[] }>();

  const loadShipInfo = async (typeID: number) => {
    if (typeID <= 0 || shipInfo.loading) {
      return;
    }
    const cacheKey = `${typeID}:${lang.value}:${uiLang.value}`;
    const cached = shipInfoCache.get(cacheKey);
    if (cached) {
      Object.assign(shipInfo, cached, { loading: false });
      return;
    }
    shipInfo.loading = true;
    try {
      const [type, bonus, units] = await Promise.all([
        getType(typeID).catch(() => undefined),
        getTypeBonus(typeID).catch(() => undefined),
        getDogmaUnits().catch(() => new Map()),
      ]);
      const bonuses: TraitGroup[] = [];
      const addGroup = (
        key: string,
        title: string,
        entries: { bonus?: number; bonusText?: unknown; unitID?: number }[] = [],
      ) => {
        const rows = entries.flatMap((entry, index) => {
          const html = pickText(entry.bonusText as never, uiLang.value);
          const unitName = entry.unitID
            ? pickText(units.get(entry.unitID)?.displayName, uiLang.value)
            : undefined;
          const value =
            typeof entry.bonus === 'number' && Number.isFinite(entry.bonus)
              ? formatAttributeValue(entry.bonus, entry.unitID, uiLang.value, unitName).text
              : undefined;
          return html || value ? [{ key: `${key}-${index}`, value, html }] : [];
        });
        if (rows.length > 0) {
          bonuses.push({ key, title, rows });
        }
      };
      // 顺序同游戏：技能加成在前，特有加成在后
      for (const group of bonus?.types ?? []) {
        const groupType = await getType(group.typeID).catch(() => undefined);
        const title = groupType ? pickLocale(groupType.name, lang.value) : String(group.typeID);
        addGroup(
          `skill-${group.typeID}`,
          i18n.t('fitting.window.perLevel', { skill: title }),
          group.bonuses,
        );
      }
      addGroup('role', i18n.t('fitting.window.roleBonus'), bonus?.roleBonuses);
      addGroup('misc', i18n.t('fitting.window.miscBonus'), bonus?.miscBonuses);
      const info = {
        description: type ? pickText(type.description, uiLang.value) : '',
        bonuses,
      };
      shipInfoCache.set(cacheKey, info);
      Object.assign(shipInfo, info, { loading: false });
    } catch {
      shipInfo.loading = false;
    }
  };

  const shipRender = computed(() => {
    try {
      return getImageUrl({
        id: fit.value.ship.type_id,
        category: 'types',
        variation: 'render',
        size: 128,
      });
    } catch {
      return '';
    }
  });

  const counts = computed<Record<RackKind, number>>(() => {
    const slots = stats.value?.slots;
    const dogma = shipDogma.value;
    return {
      high: Math.min(8, slots?.high ?? attrOf(dogma, 14)),
      medium: Math.min(8, slots?.mid ?? attrOf(dogma, 13)),
      low: Math.min(8, slots?.low ?? attrOf(dogma, 12)),
      rig: Math.min(3, slots?.rig ?? attrOf(dogma, 1137)),
      // 游戏里 T3 巡洋舰只有 4 个子系统位（核心 / 防御 / 攻击 / 推进）；SDE 的 maxSubSystems 还是旧值 5
      subsystem: Math.min(4, attrOf(dogma, 1367)),
      service: Math.min(8, slots?.service ?? attrOf(dogma, 2056)),
    };
  });

  /** 没有对应槽位的装备；引擎算出槽位数之前不判断（T3 巡洋舰船体本身的槽位数是 0） */
  const extraSlots = computed(() =>
    stats.value?.slots ? overSlots(fit.value, counts.value) : new Set<string>(),
  );

  /** 子系统类型 → 游戏里的槽位编号（125 核心、126 防御、127 攻击、128 推进） */
  const subsystemSlots = shallowRef(new Map<number, number>());
  watch(
    () => itemsOf(fit.value, 'subsystem').map((item) => item.type_id),
    async (typeIDs) => {
      const missing = typeIDs.filter((id) => !subsystemSlots.value.has(id));
      if (missing.length === 0) {
        return;
      }
      const found = await Promise.all(
        missing.map(async (id) => {
          const dogma = await getTypeDogma(id).catch(() => undefined);
          return [id, attrOf(dogma, 1366)] as const;
        }),
      );
      subsystemSlots.value = new Map([...subsystemSlots.value, ...found]);
    },
    { immediate: true },
  );

  const rackTitles = computed<Record<RackKind, string>>(() => ({
    high: i18n.t('fitting.slots.high'),
    medium: i18n.t('fitting.slots.mid'),
    low: i18n.t('fitting.slots.low'),
    rig: i18n.t('fitting.slots.rig'),
    subsystem: i18n.t('fitting.slots.subsystem'),
    service: i18n.t('fitting.slots.service'),
  }));

  const emptyLabels = computed<Record<RackKind, string>>(() => ({
    high: i18n.t('fitting.window.emptyHigh'),
    medium: i18n.t('fitting.window.emptyMid'),
    low: i18n.t('fitting.window.emptyLow'),
    rig: i18n.t('fitting.window.emptyRig'),
    subsystem: i18n.t('fitting.window.emptySub'),
    service: i18n.t('fitting.window.emptyService'),
  }));

  const stateLabels = computed<Record<State, string>>(() => ({
    offline: i18n.t('fitting.editor.state.offline'),
    online: i18n.t('fitting.editor.state.online'),
    active: i18n.t('fitting.editor.state.active'),
    overload: i18n.t('fitting.editor.state.overload'),
  }));

  /* ---------- 资源 ---------- */
  const resourceRows = (s: FitStats | undefined) => {
    if (!s) {
      return [];
    }
    const row = (key: string, label: string, used: number, total: number, digits = 1) => ({
      key,
      label,
      over: used > total,
      free: total - used,
      digits,
      left: fixedNumber(total - used, digits),
      total: fixedNumber(total, digits),
    });
    return [
      row('cpu', 'CPU', s.cpuUsed, s.cpuOutput),
      row('power', i18n.t('fitting.window.powerGrid'), s.powerUsed, s.powerOutput),
      row('calibration', i18n.t('fitting.stats.calibration'), s.calibrationUsed, s.calibration, 0),
    ];
  };
  const resources = computed(() => resourceRows(stats.value));

  /** 浏览器资源过滤用：当前已用 / 总量 */
  const browserResources = computed(() => {
    const s = stats.value;
    if (!s) {
      return undefined;
    }
    return {
      cpu: { used: s.cpuUsed, total: s.cpuOutput },
      power: { used: s.powerUsed, total: s.powerOutput },
      calibration: { used: s.calibrationUsed, total: s.calibration },
    };
  });
  return {
    shipInfo,
    loadShipInfo,
    shipRender,
    counts,
    extraSlots,
    subsystemSlots,
    rackTitles,
    emptyLabels,
    stateLabels,
    resources,
    resourceRows,
    browserResources,
  };
}
