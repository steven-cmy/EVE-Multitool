import { computed, onBeforeUnmount, ref, shallowRef, toRaw, type ComputedRef, type Ref } from 'vue';
import { groupSlots } from '@/modules/fitting/domain/weaponGroups';
import type { Fit } from '@eveshipfit/dogma-engine';
import { getType, type FittingIndexRow } from '@/core/sde';
import { fullLoadCount } from '@/shared/market/chargeLoad';
import {
  cargoToDrones,
  cargoToFighters,
  loadFromCargo,
  removeStack,
  stackQuantity,
  stackToCargo,
  swapOutToCargo,
  takeCargo,
  type BayStack,
} from '@/modules/fitting/domain/bayDrag';
import { firstEmptyIndex, itemAt, type RackKind } from '@/modules/fitting/domain/model';
import { activatePodItem } from '@/modules/fitting/domain/pod';
import { isStandupFighter } from '@/modules/fitting/domain/shipFilter';
import { IMPLANT_CATEGORY, loadPodSlots } from '@/modules/fitting/ui/loadPodSlots';
import type { BayKey, useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitCharges } from '@/modules/fitting/ui/useFitCharges';
import type { useFitCore } from '@/modules/fitting/ui/useFitCore';
import type { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import type { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import type { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import type { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { dragHint, dragPoint, endFitDrag, startFitDrag, type DragHint } from './dragState';

const CHARGE_CATEGORY = 8;
const DRONE_CATEGORY = 18;
const FIGHTER_CATEGORY = 87;

interface SlotRef {
  kind: RackKind;
  index: number;
}

/** 鼠标现在在哪里：某个舱、圆环或列表（可能正对着一个槽位）、其它地方 */
export type BayDropTarget =
  { type: 'bay'; bay: BayKey } | { type: 'area'; slot?: SlotRef } | { type: 'outside' };

/** 松手后的结果；`next` 是新的装配，没有就是不变 */
interface BayDropPlan extends DragHint {
  next?: Fit;
  label?: string;
  /** 放完要选中的槽位 */
  select?: SlotRef;
  /** 松手后显示的提示 */
  notice?: string;
  /** 删除：提示旁边带撤销 */
  removed?: boolean;
}

export type BayDragDeps = Pick<
  ReturnType<typeof useFitBase>,
  'fit' | 'selected' | 'typeName' | 'violationText' | 'flash' | 'i18n'
> &
  Pick<ReturnType<typeof useFitCore>, 'core'> &
  Pick<ReturnType<typeof useFitPlace>, 'isCore' | 'slotKindOf' | 'moduleCandidate'> &
  Pick<ReturnType<typeof useFitCharges>, 'chargeUsers'> &
  Pick<ReturnType<typeof useFitInfo>, 'counts' | 'rackTitles'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit' | 'undoFit'> &
  Pick<ReturnType<typeof useFitTabs>, 'bayStep'> & {
    indexByType: Ref<Map<number, FittingIndexRow>>;
    isStructure: Ref<boolean> | ComputedRef<boolean>;
  };

export const targetOf = (element: Element | null): BayDropTarget => {
  const bay = element?.closest<HTMLElement>('[data-bay]')?.dataset.bay;
  if (bay) {
    return { type: 'bay', bay: bay as BayKey };
  }
  if (!element?.closest('[data-fit-area]')) {
    return { type: 'outside' };
  }
  const slot = element.closest<HTMLElement>('[data-slot-kind]')?.dataset;
  return slot
    ? { type: 'area', slot: { kind: slot.slotKind as RackKind, index: Number(slot.slotIndex) } }
    : { type: 'area' };
};

/**
 * 拖动货柜、无人机舱等各舱里的物品：
 * - 拖到圆环或列表里：先试着装上、上弹或激活，不行就删掉；
 * - 拖到别的舱：移过去，放不了就留在原处；
 * - 拖到其它地方：删掉整叠。按 Esc 或拖出窗口不做任何修改。
 *
 * 拖动时算好松手后的结果并显示出来，松手时执行同一个结果。
 */
export function useBayDrag(deps: BayDragDeps) {
  const {
    fit,
    selected,
    indexByType,
    isStructure,
    core,
    isCore,
    counts,
    rackTitles,
    typeName,
    violationText,
    flash,
    i18n,
    slotKindOf,
    moduleCandidate,
    chargeUsers,
    updateFit,
    undoFit,
    bayStep,
  } = deps;

  const text = (key: string, values: Record<string, unknown> = {}) =>
    i18n.t(`fitting.window.drag.${key}`, values);
  const bayName = (bay: BayKey) => i18n.t(`fitting.window.dock.${bay}`);
  const categoryOf = (typeID: number) => indexByType.value.get(typeID)?.[1];

  const keep = (message: string, notice?: string): BayDropPlan => ({
    tone: 'keep',
    text: message,
    notice,
  });

  const remove = (stack: BayStack, reason?: string): BayDropPlan => {
    const values = { name: typeName(stack.typeID), count: stackQuantity(fit.value, stack) };
    return {
      tone: 'remove',
      text: reason ? text('removeBecause', { ...values, reason }) : text('remove', values),
      next: removeStack(fit.value, stack),
      label: 'remove item',
      notice: text('removed', values),
      removed: true,
    };
  };

  /** 激活货柜里的一件；`only` 限定只能是脑插或增效剂 */
  const planActivate = async (typeID: number, only?: 'implants' | 'boosters') => {
    const slots = await loadPodSlots(fit.value, [typeID]);
    const slot = slots.get(typeID);
    if (!slot || isStructure.value || (only && only !== `${slot.kind}s`)) {
      return { reason: i18n.t('fitting.window.cannotFit') };
    }
    const active = fit.value.items.some(
      (item) => item.slot.type === slot.kind && item.type_id === typeID,
    );
    if (active) {
      return { reason: text('alreadyActive') };
    }
    const plan: BayDropPlan = {
      tone: 'ok',
      text: text('activate', { name: typeName(typeID) }),
      next: activatePodItem(fit.value, slots, typeID),
      label: slot.kind,
    };
    return { plan };
  };

  const planMove = async (stack: BayStack, bay: BayKey): Promise<BayDropPlan> => {
    if (bay === stack.bay) {
      return keep(text('back'));
    }
    const reject = (reason = text('cannotHold', { bay: bayName(bay) })) => keep(reason, reason);
    const move = (next: Fit): BayDropPlan => ({
      tone: 'ok',
      text: text('move', { bay: bayName(bay), count: stackQuantity(fit.value, stack) }),
      next,
      label: 'move item',
    });
    if (bay === 'cargo') {
      // 建筑没有普通货柜
      if (isStructure.value) {
        return reject();
      }
      // 普通无人机的键就是 typeID
      if (stack.bay === 'drones' && stack.key !== String(stack.typeID)) {
        return reject(text('mutatedDrone'));
      }
      return move(stackToCargo(fit.value, stack));
    }
    if (stack.bay !== 'cargo') {
      return reject();
    }
    const row = indexByType.value.get(stack.typeID);
    if (bay === 'drones') {
      return row?.[1] === DRONE_CATEGORY && !isStructure.value
        ? move(cargoToDrones(fit.value, stack.typeID))
        : reject();
    }
    if (bay === 'fighters') {
      return row?.[1] === FIGHTER_CATEGORY && isStandupFighter(row[2]) === isStructure.value
        ? move(cargoToFighters(fit.value, stack.typeID))
        : reject();
    }
    if (row?.[1] !== IMPLANT_CATEGORY) {
      return reject();
    }
    const { plan, reason } = await planActivate(stack.typeID, bay);
    return plan ?? reject(reason);
  };

  /** 装满一个装备要多少发；查不到体积时按 1 发 */
  const loadCounter = async (chargeIDs: number[], moduleIDs: number[]) => {
    const ids = [...new Set([...chargeIDs, ...moduleIDs])];
    const types = new Map(
      await Promise.all(
        ids.map(async (id) => [id, await getType(id).catch(() => undefined)] as const),
      ),
    );
    return (moduleID: number, chargeID: number) =>
      fullLoadCount(types.get(moduleID)?.capacity, types.get(chargeID)?.volume) ?? 1;
  };

  const planLoad = async (stack: BayStack, slot?: SlotRef): Promise<BayDropPlan> => {
    const users = await chargeUsers(stack.typeID);
    const compatible = fit.value.items.filter(
      (item) => ['high', 'medium', 'low'].includes(item.slot.type) && users?.has(item.type_id),
    );
    if (compatible.length === 0) {
      return remove(stack, i18n.t('fitting.window.noCompatibleCharge'));
    }
    const at = compatible.find(
      (item) =>
        slot &&
        item.slot.type === slot.kind &&
        'index' in item.slot &&
        item.slot.index === slot.index,
    );
    // 落在分组的武器上时整组一起装
    const group = at
      ? new Set(
          groupSlots(fit.value, at.slot.type as RackKind, (at.slot as { index: number }).index).map(
            (s) => s.index,
          ),
        )
      : undefined;
    const items = (
      at
        ? compatible.filter(
            (item) =>
              item.slot.type === at.slot.type && group!.has((item.slot as { index: number }).index),
          )
        : compatible
    ).filter((item) => item.charge?.type_id !== stack.typeID);
    // 已经装着同一种弹药不算装不上，备用弹药不能因此被删掉
    if (items.length === 0) {
      return keep(text('alreadyLoaded'), text('alreadyLoaded'));
    }
    const countOf = await loadCounter(
      [stack.typeID, ...items.flatMap((item) => item.charge?.type_id ?? [])],
      items.map((item) => item.type_id),
    );
    const result = loadFromCargo(
      fit.value,
      stack.typeID,
      items.map((item) => ({
        kind: item.slot.type as RackKind,
        index: (item.slot as { index: number }).index,
        count: countOf(item.type_id, stack.typeID),
        returned:
          item.charge && !isStructure.value ? countOf(item.type_id, item.charge.type_id) : 0,
      })),
    );
    return {
      tone: 'ok',
      text: text('load', { modules: result.loaded, count: result.used }),
      next: result.fit,
      label: 'load charge',
    };
  };

  const planFit = async (stack: BayStack, slot?: SlotRef): Promise<BayDropPlan> => {
    const kind = await slotKindOf(stack.typeID);
    if (!kind) {
      return remove(stack, i18n.t('fitting.window.cannotFit'));
    }
    const base = takeCargo(fit.value, stack.typeID, 1);
    const attempts: { index: number; base: Fit }[] = [];
    const occupant = slot?.kind === kind ? itemAt(fit.value, kind, slot.index) : undefined;
    // 正对着的槽位优先；已经装着同一种装备时换了也没有意义，改找空槽
    if (slot?.kind === kind && occupant?.type_id !== stack.typeID) {
      let swapped = base;
      if (occupant && !isStructure.value) {
        const charge = occupant.charge?.type_id;
        const countOf = charge && (await loadCounter([charge], [occupant.type_id]));
        swapped = swapOutToCargo(
          base,
          kind,
          slot.index,
          charge && countOf ? countOf(occupant.type_id, charge) : 0,
        );
      }
      attempts.push({ index: slot.index, base: swapped });
    }
    const empty = firstEmptyIndex(fit.value, kind, counts.value[kind]);
    if (empty >= 0 && attempts[0]?.index !== empty) {
      attempts.push({ index: empty, base });
    }
    let reason = i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] });
    for (const attempt of attempts) {
      const { candidate, blocked } = await moduleCandidate(
        attempt.base,
        kind,
        attempt.index,
        stack.typeID,
      );
      if (!blocked) {
        return {
          tone: 'ok',
          text: text('fit', { name: typeName(stack.typeID) }),
          next: candidate,
          label: 'drop module',
          select: { kind, index: attempt.index },
        };
      }
      reason = violationText(blocked);
    }
    return remove(stack, reason);
  };

  const planArea = async (stack: BayStack, slot?: SlotRef): Promise<BayDropPlan> => {
    if (stack.bay === 'implants' || stack.bay === 'boosters') {
      return remove(stack, text('alreadyActive'));
    }
    if (stack.bay !== 'cargo') {
      return remove(stack, i18n.t('fitting.window.cannotFit'));
    }
    if (isCore(stack.typeID)) {
      // 建筑要的核心在货柜里就算装上了
      return core.value?.typeID === stack.typeID
        ? keep(text('coreInstalled'))
        : remove(stack, i18n.t('fitting.window.cannotFit'));
    }
    const category = categoryOf(stack.typeID);
    if (category === CHARGE_CATEGORY) {
      return planLoad(stack, slot);
    }
    if (category === IMPLANT_CATEGORY) {
      const { plan, reason } = await planActivate(stack.typeID);
      return plan ?? remove(stack, reason);
    }
    return planFit(stack, slot);
  };

  const planFor = (stack: BayStack, target: BayDropTarget): Promise<BayDropPlan> => {
    if (target.type === 'bay') {
      return planMove(stack, target.bay);
    }
    return target.type === 'area' ? planArea(stack, target.slot) : Promise.resolve(remove(stack));
  };

  /* ---------- 拖动过程 ---------- */
  interface Session {
    stack: BayStack;
    /** 拖动开始时的装配；期间装配变了（撤销、切标签页）就作废 */
    fit: Fit;
    plans: Map<string, Promise<BayDropPlan>>;
    hover?: string;
  }
  let session: Session | undefined;
  /** 鼠标正对着的舱（高亮用） */
  const bayOver = ref<BayKey>();

  const planOnce = (current: Session, target: BayDropTarget) => {
    const key = JSON.stringify(target);
    let plan = current.plans.get(key);
    if (!plan) {
      plan = planFor(current.stack, target);
      current.plans.set(key, plan);
    }
    return { key, plan };
  };

  const onDragOver = (event: DragEvent) => {
    const current = session;
    if (!current) {
      return;
    }
    // 整个页面都能松手，拖到圆环外才能删除
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    dragPoint.value = { x: event.clientX, y: event.clientY };
    const target = targetOf(event.target as Element | null);
    const { key, plan } = planOnce(current, target);
    if (current.hover === key) {
      return;
    }
    current.hover = key;
    bayOver.value =
      target.type === 'bay' && target.bay !== current.stack.bay ? target.bay : undefined;
    dragHint.value = undefined;
    void plan
      .then((result) => {
        if (session === current && current.hover === key) {
          dragHint.value = { text: result.text, tone: result.tone };
        }
      })
      .catch(() => undefined);
  };

  const stop = () => {
    session = undefined;
    bayOver.value = undefined;
    dragHint.value = undefined;
    document.removeEventListener('dragover', onDragOver, true);
    document.removeEventListener('drop', onDrop, true);
    document.removeEventListener('dragend', stop, true);
  };

  /** 刚删掉的那一叠：装配没有再变时可以撤销 */
  const removed = shallowRef<{ text: string; fit: Fit }>();
  const removedNotice = computed(() =>
    removed.value && toRaw(fit.value) === removed.value.fit ? removed.value.text : undefined,
  );
  const undoRemoved = () => {
    removed.value = undefined;
    bayStep(undoFit);
  };

  const onDrop = async (event: DragEvent) => {
    const current = session;
    if (!current) {
      return;
    }
    event.preventDefault();
    const { plan } = planOnce(current, targetOf(event.target as Element | null));
    stop();
    endFitDrag();
    let result: BayDropPlan;
    try {
      result = await plan;
    } catch {
      // 数据没读到：不确定能不能装，保持原样
      flash(text('failed'));
      return;
    }
    if (toRaw(fit.value) !== current.fit) {
      return;
    }
    const { next } = result;
    if (next) {
      bayStep(() => updateFit(() => next, result.label));
      if (result.select) {
        selected.value = [result.select];
      }
    }
    if (result.removed && result.notice) {
      removed.value = { text: result.notice, fit: toRaw(fit.value) };
    } else if (result.notice) {
      flash(result.notice);
    }
  };

  const startBayDrag = (event: DragEvent, stack: BayStack) => {
    stop();
    session = { stack, fit: toRaw(fit.value), plans: new Map() };
    // 名字是链接，浏览器会自动带上网址；清掉，只留自己的类型
    event.dataTransfer?.clearData();
    event.dataTransfer?.setData('application/x-eve-bay', String(stack.typeID));
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    startFitDrag({
      source: 'bay',
      typeID: stack.typeID,
      categoryID: categoryOf(stack.typeID),
      stack,
    });
    document.addEventListener('dragover', onDragOver, true);
    document.addEventListener('drop', onDrop, true);
    // 没有松在页面里（Esc 或拖出窗口）：只收尾，不修改
    document.addEventListener('dragend', stop, true);
  };

  onBeforeUnmount(stop);

  return { startBayDrag, bayOver, removedNotice, undoRemoved };
}
