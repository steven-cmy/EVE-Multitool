import type { DropdownOption } from 'naive-ui';
import type { Fit as EsfFit, FitItem } from '@eveshipfit/dogma-engine';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { fetchDynamicItem } from '@/core/esi/dynamicItem';
import {
  getDogmaAttributes,
  getDogmaUnits,
  getTypeDogma,
  loadMutaplasmids,
  pickLocale,
  pickText,
  type Mutaplasmid,
} from '@/core/sde';
import {
  findMutaplasmid,
  mutatedValues,
  mutationDetails,
  type RolledMutation,
} from '@/modules/fitting/domain/exportDetails';
import { droneKey, firstEmptyIndex, itemAt, setModule } from '@/modules/fitting/domain/model';
import {
  clampRoll,
  formatMutation,
  highIsGood,
  mutaplasmidsFor,
  mutationRanges,
  replaceItem,
  withMutation,
  withoutMutation,
  type MutationRange,
  type SingleItem,
} from '@/modules/fitting/domain/mutation';
import {
  baseValues,
  resolveMutation,
  rollMutation,
  type MutationProblem,
} from '@/modules/fitting/ui/resolveMutation';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';

export type FitMutationDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'fit'
  | 'flash'
  | 'i18n'
  | 'lang'
  | 'uiLang'
  | 'hasShip'
  | 'selected'
  | 'primarySelected'
  | 'history'
  | 'bayPopup'
  | 'conditions'
  | 'activeTabId'
  | 'indexByType'
  | 'typeName'
  | 'englishName'
  | 'violationText'
> &
  Pick<ReturnType<typeof useFitInfo>, 'counts' | 'rackTitles'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitTabs>, 'closeBay' | 'persist'> &
  Pick<ReturnType<typeof useFitPlace>, 'slotKindOf' | 'validateCandidate'>;

/** 编辑窗口里的一项属性 */
export interface MutationRow extends MutationRange {
  label: string;
  unitID?: number;
  unitName: string;
  highIsGood: boolean;
  value: number;
}

interface Editing {
  /** 在 fit.items 里的位置 */
  index: number;
  resultType: number;
  mutaplasmid: Mutaplasmid;
  base: number;
  ranges: MutationRange[];
  /** 打开时的数值，“撤销修改”用 */
  initial: Record<number, number>;
  rolls: Record<number, number>;
}

/** 拖动滑块时每隔这么久重算一次 */
const APPLY_DELAY = 120;
/** 停手这么久之后记一条历史 */
const RECORD_DELAY = 800;

const DRONE_CATEGORY = 18;

export function useFitMutation(deps: FitMutationDeps) {
  const {
    fit,
    flash,
    i18n,
    lang,
    uiLang,
    hasShip,
    selected,
    primarySelected,
    history,
    bayPopup,
    conditions,
    activeTabId,
    indexByType,
    typeName,
    englishName,
    violationText,
    counts,
    rackTitles,
    updateFit,
    closeBay,
    persist,
    slotKindOf,
    validateCandidate,
  } = deps;

  /** 深渊装备 → 突变质体；索引较旧或还没加载完时为空，菜单里不出现突变项 */
  const table = shallowRef(new Map<number, Mutaplasmid[]>());
  const loadMutationData = async () => {
    table.value = await loadMutaplasmids().catch(() => new Map());
  };

  const editing = shallowRef<Editing>();
  const rows = ref<MutationRow[]>([]);
  let applyTimer: number | undefined;
  let recordTimer: number | undefined;
  /** 已经记进历史的无人机键：撤销后还要能找回放出数量，不能删 */
  let recordedKey: string | undefined;

  /* ---------- 改装配 ---------- */

  /** 无人机换了数值就换了键，放出数量跟着走 */
  const moveActive = (from: string, to: string) => {
    const active = conditions.activeDrones.value;
    if (from === to || active[from] === undefined) {
      return;
    }
    const next = { ...active, [to]: active[from] };
    // 拖动过程中的中间值不用留
    if (editing.value && from !== recordedKey && from.includes(':')) {
      delete next[from];
    }
    conditions.activeDrones.value = next;
  };

  const replaceAt = (current: EsfFit, index: number, item: FitItem): EsfFit => {
    const before = current.items[index]!;
    if (before.slot.type === 'drone_bay') {
      moveActive(droneKey(before), droneKey(item));
    }
    return replaceItem(current, index, item);
  };

  const editedItem = (): FitItem | undefined => {
    const target = editing.value;
    const item = target && fit.value.items[target.index];
    return item && item.type_id === target.resultType && item.mutation?.base === target.base
      ? item
      : undefined;
  };

  const stopApply = () => {
    window.clearTimeout(applyTimer);
    applyTimer = undefined;
  };
  const stopRecord = () => {
    window.clearTimeout(recordTimer);
    recordTimer = undefined;
  };

  const record = () => {
    if (recordTimer === undefined) {
      return;
    }
    stopRecord();
    const item = editedItem();
    if (!item) {
      return;
    }
    recordedKey = droneKey(item);
    // 舱室窗口开着时，关闭窗口会记一条
    if (!bayPopup.value) {
      history.record(fit.value, 'mutate');
      persist();
    }
  };

  const applyRolls = () => {
    stopApply();
    const target = editing.value;
    const item = editedItem();
    if (!target || !item) {
      return;
    }
    const mutation: RolledMutation = {
      base: target.base,
      attributes: { ...target.rolls },
      mutaplasmid: target.mutaplasmid.id,
    };
    updateFit(
      (current) =>
        replaceAt(current, target.index, withMutation(item, target.resultType, mutation)),
      'mutate',
      { recordHistory: false },
    );
    stopRecord();
    recordTimer = window.setTimeout(record, RECORD_DELAY);
  };

  const showRolls = (target: Editing, rolls: Record<number, number>) => {
    target.rolls = rolls;
    rows.value = rows.value.map((row) => ({ ...row, value: rolls[row.attribute] ?? row.value }));
  };

  const setRolls = (rolls: Record<number, number>, delay = 0) => {
    const target = editing.value;
    if (!target) {
      return;
    }
    showRolls(target, rolls);
    if (delay === 0) {
      applyRolls();
    } else if (applyTimer === undefined) {
      applyTimer = window.setTimeout(applyRolls, delay);
    }
  };

  /** 还没写回的改动立刻写回 */
  const flushRolls = () => {
    if (applyTimer !== undefined) {
      applyRolls();
    }
  };

  /* ---------- 编辑窗口 ---------- */

  /** 不写回装配、直接关：装配已经换成别的了 */
  const dropEditor = () => {
    stopApply();
    stopRecord();
    editing.value = undefined;
    rows.value = [];
    recordedKey = undefined;
  };

  const closeEditor = () => {
    flushRolls();
    record();
    dropEditor();
  };

  const openEditor = async (index: number) => {
    closeEditor();
    const item = fit.value.items[index];
    const base = item?.mutation?.base;
    if (!item || base === undefined) {
      return;
    }
    const [values, attributes, units] = await Promise.all([
      baseValues(base),
      getDogmaAttributes(),
      getDogmaUnits(),
    ]);
    if (fit.value.items[index] !== item) {
      return;
    }
    const mutaplasmid = findMutaplasmid(item, table.value.get(item.type_id) ?? [], (id) =>
      values.get(id),
    );
    if (!mutaplasmid) {
      flash(i18n.t('fitting.mutation.unknownMutaplasmid'));
      return;
    }
    const ranges = mutationRanges(mutaplasmid, (id) => values.get(id));
    const known = mutatedValues(item);
    const rolls = Object.fromEntries(
      ranges.map((range) => [
        range.attribute,
        known.get(range.attribute) ?? clampRoll(range, range.base),
      ]),
    );
    recordedKey = droneKey(item);
    editing.value = {
      index,
      resultType: item.type_id,
      mutaplasmid,
      base,
      ranges,
      initial: { ...rolls },
      rolls,
    };
    const groupID = indexByType.value.get(base)?.[2];
    rows.value = ranges
      // 基础值为 0 的属性怎么突变都是 0
      .filter((range) => range.low !== range.high)
      .map((range) => {
        const attribute = attributes.get(range.attribute);
        return {
          ...range,
          label:
            pickLocale(attribute?.displayName, lang.value) ||
            attribute?.name ||
            String(range.attribute),
          unitID: attribute?.unitID,
          unitName: pickText(units.get(attribute?.unitID ?? -1)?.displayName, uiLang.value),
          highIsGood: attribute ? highIsGood(groupID, attribute) : true,
          value: rolls[range.attribute]!,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, lang.value));
  };

  const setRoll = (attribute: number, value: number) => {
    const target = editing.value;
    const range = target?.ranges.find((entry) => entry.attribute === attribute);
    if (target && range) {
      setRolls({ ...target.rolls, [attribute]: clampRoll(range, value) }, APPLY_DELAY);
    }
  };
  const mapRanges = (value: (range: MutationRange) => number) =>
    Object.fromEntries(
      (editing.value?.ranges ?? []).map((range) => [
        range.attribute,
        clampRoll(range, value(range)),
      ]),
    );
  const resetRolls = () => setRolls(mapRanges((range) => range.base));
  const randomRolls = () =>
    setRolls(
      mapRanges((range) =>
        Number((range.low + Math.random() * (range.high - range.low)).toPrecision(7)),
      ),
    );
  const undoRolls = () => setRolls({ ...editing.value?.initial });

  // 撤销、卸下、换标签页等改了这件装备：数值跟着更新，装备不在了就关掉
  watch(activeTabId, dropEditor, { flush: 'sync' });
  watch(fit, () => {
    const target = editing.value;
    if (!target) {
      return;
    }
    const item = editedItem();
    if (!item) {
      dropEditor();
      return;
    }
    const known = mutatedValues(item);
    if (
      applyTimer === undefined &&
      Object.entries(target.rolls).some(([id, value]) => known.get(Number(id)) !== value)
    ) {
      stopRecord();
      recordedKey = droneKey(item);
      showRolls(target, { ...target.rolls, ...Object.fromEntries(known) });
    }
  });
  onScopeDispose(() => {
    stopApply();
    stopRecord();
  });

  const editor = computed(() =>
    editing.value
      ? {
          typeID: editing.value.resultType,
          name: typeName(editing.value.resultType),
          baseName: typeName(editing.value.base),
          mutaplasmidName: typeName(editing.value.mutaplasmid.id),
        }
      : undefined,
  );

  /* ---------- 菜单 ---------- */

  /** 右键菜单 / 无人机行的突变项；targets 是 fit.items 里的位置 */
  const mutationOptions = (targets: number[]): DropdownOption[] => {
    const items = targets
      .map((index) => fit.value.items[index])
      .filter((item) => item !== undefined);
    const first = items[0];
    if (!first || items.some((item) => item.type_id !== first.type_id)) {
      return [];
    }
    if (items.every((item) => item.mutation)) {
      const base = first.mutation!.base;
      const revert = {
        label: items.every((item) => item.mutation!.base === base)
          ? i18n.t('fitting.mutation.revert', { name: typeName(base) })
          : i18n.t('fitting.mutation.revertAll'),
        key: 'mutation:revert',
      };
      return items.length === 1
        ? [
            { label: i18n.t('fitting.mutation.edit'), key: 'mutation:edit' },
            { label: i18n.t('fitting.mutation.copy'), key: 'mutation:copy' },
            revert,
          ]
        : [revert];
    }
    const usable = mutaplasmidsFor(table.value, first.type_id);
    if (usable.length === 0) {
      return [];
    }
    return [
      {
        label: i18n.t('fitting.mutation.apply'),
        key: 'mutation',
        children: usable
          .map(({ mutaplasmid }) => ({
            label: typeName(mutaplasmid.id),
            key: `mutation:apply:${mutaplasmid.id}`,
          }))
          .sort((a, b) => a.label.localeCompare(b.label, lang.value)),
      },
    ];
  };

  const applyMutaplasmid = async (targets: number[], mutaplasmidID: number) => {
    const before = fit.value;
    const base = before.items[targets[0]!]?.type_id;
    const resolved = base === undefined ? 'base' : await rollMutation(base, mutaplasmidID);
    if (typeof resolved === 'string' || fit.value !== before) {
      return;
    }
    updateFit(
      (current) =>
        targets.reduce(
          (next, index) =>
            replaceAt(
              next,
              index,
              withMutation(next.items[index]!, resolved.resultType, resolved.mutation),
            ),
          current,
        ),
      'apply mutaplasmid',
    );
    if (targets.length === 1) {
      await openEditor(targets[0]!);
    }
  };

  const copyItem = async (index: number) => {
    const item = fit.value.items[index];
    if (!item?.mutation) {
      return;
    }
    const [values, attributes] = await Promise.all([
      baseValues(item.mutation.base),
      getDogmaAttributes(),
    ]);
    const details = mutationDetails(
      item,
      findMutaplasmid(item, table.value.get(item.type_id) ?? [], (id) => values.get(id)),
      (id) => attributes.get(id)?.name,
    );
    if (!details) {
      flash(i18n.t('fitting.mutation.unknownMutaplasmid'));
      return;
    }
    try {
      await navigator.clipboard.writeText(formatMutation(details, englishName));
      flash(i18n.t('fitting.mutation.copied'));
    } catch {
      flash(i18n.t('fitting.mutation.copyFailed'));
    }
  };

  const revertItems = (targets: number[]) => {
    if (editing.value && targets.includes(editing.value.index)) {
      closeEditor();
    }
    updateFit(
      (current) =>
        targets.reduce(
          (next, index) => replaceAt(next, index, withoutMutation(next.items[index]!)),
          current,
        ),
      'revert mutation',
    );
  };

  const onMutationSelect = async (targets: number[], key: string) => {
    const [first] = targets;
    if (first === undefined) {
      return;
    }
    if (key === 'mutation:edit') {
      await openEditor(first);
    } else if (key === 'mutation:copy') {
      await copyItem(first);
    } else if (key === 'mutation:revert') {
      revertItems(targets);
    } else if (key.startsWith('mutation:apply:')) {
      await applyMutaplasmid(targets, Number(key.slice('mutation:apply:'.length)));
    }
  };

  /** 一组无人机在 fit.items 里的位置 */
  const droneTargets = (key: string): number[] =>
    fit.value.items.flatMap((item, index) =>
      item.slot.type === 'drone_bay' && droneKey(item) === key ? [index] : [],
    );

  const copyEdited = async () => {
    flushRolls();
    if (editing.value) {
      await copyItem(editing.value.index);
    }
  };
  const revertEdited = () => {
    if (editing.value) {
      revertItems([editing.value.index]);
    }
  };

  /* ---------- 导入单件 ---------- */

  const problemText = (problem: MutationProblem, single: SingleItem): string => {
    if (problem === 'base') {
      return i18n.t('fitting.mutation.unknownBase', {
        name: single.kind === 'text' ? single.baseName : single.typeID,
      });
    }
    return problem === 'mutaplasmid'
      ? i18n.t('fitting.mutation.unknownMutaplasmid')
      : i18n.t('fitting.mutation.mismatch');
  };

  const resolveSingle = async (single: SingleItem) => {
    if (single.kind === 'text') {
      return resolveMutation(single);
    }
    const item = await fetchDynamicItem(single.typeID, single.itemID);
    return rollMutation(item.base, item.mutaplasmid, item.attributes, true);
  };

  /** 把一件深渊装备（文本或游戏链接）装进当前装配；返回物品名，失败时抛出原因 */
  const importSingle = async (single: SingleItem): Promise<string> => {
    if (!hasShip.value) {
      throw new Error(i18n.t('fitting.window.emptyShipTitle'));
    }
    const resolved = await resolveSingle(single);
    if (typeof resolved === 'string') {
      throw new Error(problemText(resolved, single));
    }
    const { resultType, mutation } = resolved;
    const name = typeName(resultType);
    if (bayPopup.value) {
      closeBay();
    }

    if (indexByType.value.get(mutation.base)?.[1] === DRONE_CATEGORY) {
      const drone = withMutation(
        { type_id: resultType, slot: { type: 'drone_bay' }, state: 'active', quantity: 1 },
        resultType,
        mutation,
      );
      const same = droneTargets(droneKey(drone))[0];
      updateFit((current) => {
        const existing = same === undefined ? undefined : current.items[same];
        return existing
          ? replaceItem(current, same!, { ...existing, quantity: (existing.quantity ?? 1) + 1 })
          : { ...current, items: [...current.items, drone] };
      }, 'import item');
      return name;
    }

    const kind = await slotKindOf(resultType);
    if (!kind) {
      throw new Error(i18n.t('fitting.window.cannotFit'));
    }
    const total = counts.value[kind];
    const chosen = primarySelected.value;
    // 选中的是同类空槽就装在那里；不替换已经装上的装备
    const index =
      chosen?.kind === kind && chosen.index < total && !itemAt(fit.value, kind, chosen.index)
        ? chosen.index
        : firstEmptyIndex(fit.value, kind, total);
    if (index < 0) {
      throw new Error(i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }));
    }
    const dogma = await getTypeDogma(resultType);
    const state = dogma?.dogmaEffects.some((effect) => effect.isDefault) ? 'active' : 'online';
    const placed = setModule(fit.value, kind, index, resultType, state);
    const last = placed.items.length - 1;
    const candidate = replaceItem(
      placed,
      last,
      withMutation(placed.items[last]!, resultType, mutation),
    );
    const blocked = await validateCandidate(candidate);
    if (blocked) {
      throw new Error(violationText(blocked));
    }
    updateFit(() => candidate, 'import item');
    selected.value = [{ kind, index }];
    return name;
  };

  return {
    loadMutationData,
    editor,
    editorRows: rows,
    setRoll,
    resetRolls,
    randomRolls,
    undoRolls,
    copyEdited,
    revertEdited,
    closeEditor,
    mutationOptions,
    onMutationSelect,
    droneTargets,
    importSingle,
  };
}
