import {
  type RackKind,
  itemAt,
  chargeFits,
  setCharge,
  addDrone,
  swapSlots,
  firstEmptyIndex,
  clearSlot,
  setModule,
} from '@/modules/fitting/domain/model';
import type { State } from '@eveshipfit/dogma-engine';
import type { SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import {
  getTypeDogma,
  loadAbyssalBases,
  getMarketGroupMap,
  type SdeMarketGroup,
  type FittingIndexRow,
  getType,
  pickLocale,
} from '@/core/sde';
import { menuLists } from '@/modules/fitting/domain/menuLists';
import { computed, h, type VNodeChild } from 'vue';
import { getImageUrl } from '@/core/images';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitView } from '@/modules/fitting/ui/useFitView';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitCharges } from '@/modules/fitting/ui/useFitCharges';

export type FitSlotsDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'selected'
  | 'fit'
  | 'cloakTypes'
  | 'flash'
  | 'i18n'
  | 'slotFilter'
  | 'mode'
  | 'showBrowser'
  | 'menu'
  | 'variants'
  | 'similar'
  | 'indexByType'
  | 'lang'
  | 'violationText'
> &
  Pick<ReturnType<typeof useFitView>, 'caps'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitInfo>, 'counts' | 'rackTitles' | 'stateLabels'> &
  Pick<
    ReturnType<typeof useFitPlace>,
    'openBrowser' | 'slotKindOf' | 'placeModule' | 'validateCandidate'
  > &
  Pick<ReturnType<typeof useFitCharges>, 'chargeSpecOf' | 'groupsOf' | 'applyChargeToAll'>;

export function useFitSlots(deps: FitSlotsDeps) {
  const {
    selected,
    fit,
    cloakTypes,
    flash,
    i18n,
    slotFilter,
    mode,
    showBrowser,
    menu,
    variants,
    similar,
    indexByType,
    lang,
    violationText,
    caps,
    updateFit,
    counts,
    rackTitles,
    stateLabels,
    openBrowser,
    slotKindOf,
    placeModule,
    validateCandidate,
    chargeSpecOf,
    groupsOf,
    applyChargeToAll,
  } = deps;
  const slotKeyOf = (slot: { kind: RackKind; index: number }) => `${slot.kind}-${slot.index}`;

  const isSlotSelected = (kind: RackKind, index: number): boolean =>
    selected.value.some((slot) => slot.kind === kind && slot.index === index);

  const clampState = (item: { type_id: number }, next: State): State => {
    if (next === 'active' && !caps.value?.activatable.has(item.type_id)) {
      return 'online';
    }
    if (next === 'overload') {
      if (caps.value?.heatable.has(item.type_id)) {
        return 'overload';
      }
      return caps.value?.activatable.has(item.type_id) ? 'active' : 'online';
    }
    return next;
  };

  /** 应用状态到一组槽位；隐身逻辑：开隐身会关掉其它装备，隐身期间其它装备不能开启 */
  const applyStateToSlots = (slots: { kind: RackKind; index: number }[], next: State) => {
    const entries = slots
      .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
      .filter(
        (
          entry,
        ): entry is {
          slot: { kind: RackKind; index: number };
          item: NonNullable<typeof entry.item>;
        } => Boolean(entry.item),
      );
    if (entries.length === 0) {
      return;
    }
    const keys = new Set(entries.map((entry) => slotKeyOf(entry.slot)));
    const activating = next === 'active' || next === 'overload';
    const cloakTarget = entries.some((entry) => cloakTypes.value.has(entry.item.type_id));
    const otherCloakActive = fit.value.items.some(
      (item) =>
        !keys.has(`${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`) &&
        (item.state === 'active' || item.state === 'overload') &&
        cloakTypes.value.has(item.type_id),
    );
    if (!cloakTarget && activating && otherCloakActive) {
      flash(i18n.t('fitting.window.cloakActive'));
      return;
    }
    const wanted = new Map<string, State>();
    for (const entry of entries) {
      wanted.set(slotKeyOf(entry.slot), clampState(entry.item, next));
    }
    const cloakActivating = cloakTarget && activating;
    updateFit(
      (current) => ({
        ...current,
        items: current.items.map((item) => {
          const key = `${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`;
          const state = wanted.get(key);
          if (state) {
            return { ...item, state };
          }
          if (cloakActivating && (item.state === 'active' || item.state === 'overload')) {
            return { ...item, state: 'online' };
          }
          return item;
        }),
      }),
      cloakActivating ? 'cloak' : 'state',
      { recordHistory: false },
    );
  };

  let slotTimer: number | undefined;

  const cancelSlotTimer = () => {
    if (slotTimer !== undefined) {
      window.clearTimeout(slotTimer);
      slotTimer = undefined;
    }
  };

  const nextStateFor = (item: { type_id: number; state: State }, reverse: boolean): State => {
    const order: State[] = ['offline', 'online', 'active', 'overload'];
    let index = order.indexOf(item.state);
    for (let step = 0; step < order.length; step++) {
      index = (index + (reverse ? -1 : 1) + order.length) % order.length;
      const candidate = order[index]!;
      if (candidate === 'active' && !caps.value?.activatable.has(item.type_id)) {
        continue;
      }
      if (candidate === 'overload' && !caps.value?.heatable.has(item.type_id)) {
        continue;
      }
      return candidate;
    }
    return item.state;
  };

  const cycleState = (kind: RackKind, index: number, reverse: boolean) => {
    const item = itemAt(fit.value, kind, index);
    if (!item) {
      return;
    }
    const slots = selected.value.some((slot) => slot.kind === kind && slot.index === index)
      ? selected.value
      : [{ kind, index }];
    applyStateToSlots(slots, nextStateFor(item, reverse));
  };

  const cycleSlotState = (kind: RackKind, index: number, reverse: boolean) => {
    cycleState(kind, index, reverse);
  };

  /** 单击：延迟 220ms 执行开关，避免和双击选中冲突 */
  const onSlotActivate = (kind: RackKind, index: number, event: MouseEvent) => {
    const item = itemAt(fit.value, kind, index);
    const inSelection = isSlotSelected(kind, index);

    if (selected.value.length > 0 && !inSelection) {
      cancelSlotTimer();
      selected.value = [...selected.value, { kind, index }];
      slotFilter.value = kind;
      return;
    }

    if (!item) {
      return;
    }
    if (event.shiftKey) {
      cancelSlotTimer();
      cycleSlotState(kind, index, true);
      return;
    }
    cancelSlotTimer();
    slotTimer = window.setTimeout(() => {
      slotTimer = undefined;
      cycleSlotState(kind, index, false);
    }, 220);
  };

  const clearSelection = () => {
    cancelSlotTimer();
    selected.value = [];
  };

  /** 双击：进入选择模式；再次双击已选中项则全选同型装备/槽位 */
  const onSlotInspect = (kind: RackKind, index: number) => {
    cancelSlotTimer();
    const item = itemAt(fit.value, kind, index);
    const wasSelected = isSlotSelected(kind, index);
    if (wasSelected) {
      if (item) {
        const ids = new Set(
          fit.value.items
            .filter((entry) => entry.type_id === item.type_id && 'index' in entry.slot)
            .map((entry) => ({
              kind: entry.slot.type as RackKind,
              index: (entry.slot as { index: number }).index,
            })),
        );
        selected.value = ids.size > 0 ? [...ids] : [{ kind, index }];
      } else {
        selected.value = Array.from({ length: counts.value[kind] }, (_, slotIndex) => ({
          kind,
          index: slotIndex,
        })).filter((slot) => !itemAt(fit.value, slot.kind, slot.index));
      }
    } else {
      selected.value = [{ kind, index }];
    }
    slotFilter.value = kind;
    openBrowser('modules');
    if (mode.value !== 'desktop') {
      showBrowser.value = true;
    }
  };

  /** 拖放：浏览器 → 槽位；槽位 → 同类型槽位（移动/替换） */
  const onSlotDrop = async (kind: RackKind, index: number, payload: SlotDropPayload) => {
    if (payload.kind === 'type') {
      if (payload.categoryID === 8) {
        const target = itemAt(fit.value, kind, index);
        const spec = await chargeSpecOf(payload.typeID);
        if (!target || !spec) {
          flash(i18n.t('fitting.window.noCompatibleCharge'));
          return;
        }
        const dogma = await getTypeDogma(target.type_id);
        const attributes = new Map(
          (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
        );
        if (groupsOf(attributes).length === 0 || !chargeFits({ attributes }, spec)) {
          flash(i18n.t('fitting.window.noCompatibleCharge'));
          return;
        }
        updateFit((current) => setCharge(current, kind, index, payload.typeID), 'load charge');
        return;
      }
      if (payload.categoryID === 18) {
        updateFit((current) => addDrone(current, payload.typeID), 'add drone');
        return;
      }
      if (payload.slotKind && payload.slotKind !== kind) {
        return;
      }
      const actual = await slotKindOf(payload.typeID);
      if (actual !== kind) {
        flash(i18n.t('fitting.window.cannotFit'));
        return;
      }
      await placeModule(kind, index, payload.typeID, 'drop module');
      return;
    }

    const fromKind = payload.fromKind;
    const fromIndex = payload.fromIndex;
    if (fromKind === undefined || fromIndex === undefined || fromKind !== kind) {
      return;
    }
    // 同类型槽位：目标有装备就交换，目标为空就移动（状态和弹药一起走）
    updateFit((current) => swapSlots(current, fromKind, fromIndex, kind, index), 'swap module');
    selected.value = [{ kind, index }];
  };

  const onListDrop = (kind: RackKind, index: number, payload: unknown) => {
    void onSlotDrop(kind, index, payload as SlotDropPayload);
  };

  /** 拖到圆环空白 / 拖离槽位：浏览器装备自动进第一个可用槽，已装装备卸下 */
  const onLooseDrop = async (payload: SlotDropPayload) => {
    if (payload.kind === 'slot') {
      onUnfitDrop(payload);
      return;
    }
    if (payload.categoryID === 8) {
      await applyChargeToAll(payload.typeID);
      return;
    }
    if (payload.categoryID === 18) {
      updateFit((current) => addDrone(current, payload.typeID), 'add drone');
      return;
    }
    const kind = payload.slotKind ?? (await slotKindOf(payload.typeID));
    if (!kind) {
      flash(i18n.t('fitting.window.cannotFit'));
      return;
    }
    const total = counts.value[kind];
    const index = firstEmptyIndex(fit.value, kind, total);
    if (index < 0) {
      flash(i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }));
      return;
    }
    await placeModule(kind, index, payload.typeID, 'drop module');
  };

  const onUnfitDrop = (payload: SlotDropPayload) => {
    if (payload.fromKind === undefined || payload.fromIndex === undefined) {
      return;
    }
    updateFit(
      (current) => clearSlot(current, payload.fromKind!, payload.fromIndex!),
      'unfit module',
    );
    selected.value = [];
  };

  const openMenu = (kind: RackKind, index: number, x: number, y: number) => {
    if (!itemAt(fit.value, kind, index)) {
      return;
    }
    menu.kind = kind;
    menu.index = index;
    menu.x = x;
    menu.y = y;
    menu.show = true;
  };

  const onMenuSlot = async (kind: RackKind, index: number, event: MouseEvent) => {
    if (!isSlotSelected(kind, index)) {
      selected.value = [{ kind, index }];
    }
    const selectedEntries = selected.value
      .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
      .filter(
        (
          entry,
        ): entry is {
          slot: { kind: RackKind; index: number };
          item: NonNullable<typeof entry.item>;
        } => Boolean(entry.item),
      );
    if (selectedEntries.length === 0) {
      return;
    }
    variants.value = [];
    similar.value = [];
    menu.kind = kind;
    menu.index = index;
    menu.x = event.clientX;
    menu.y = event.clientY;
    menu.show = false;

    const first = selectedEntries[0]!.item;
    const sameType = selectedEntries.every((entry) => entry.item.type_id === first.type_id);
    if (sameType) {
      const row = indexByType.value.get(first.type_id);
      if (row) {
        const [bases, marketGroups] = await Promise.all([
          loadAbyssalBases().catch(() => new Map<number, number[]>()),
          getMarketGroupMap().catch(() => new Map<number, SdeMarketGroup>()),
        ]);
        const lists = menuLists({
          row,
          rows: indexByType.value.values(),
          abyssalBases: bases,
          marketParent: new Map([...marketGroups].map(([id, group]) => [id, group.parentGroupID])),
        });
        const variantsRows = lists.variants.map((id) => indexByType.value.get(id)!);
        // 相似只保留能通过“添加装备”同一套校验（validateCandidate）装上去的：
        // 舰船/船组限制、槽位、改装件尺寸、数量限制等；CPU/PG/技能不足不阻断，所以不过滤
        const fittable = async (typeID: number): Promise<boolean> => {
          let candidate = fit.value;
          for (const entry of selectedEntries) {
            candidate = setModule(
              candidate,
              entry.slot.kind,
              entry.slot.index,
              typeID,
              entry.item.state,
            );
          }
          return !(await validateCandidate(candidate));
        };
        const similarIds: number[] = [];
        for (let i = 0; i < lists.similar.length; i += 8) {
          const batch = lists.similar.slice(i, i + 8);
          const flags = await Promise.all(batch.map(fittable));
          batch.forEach((id, n) => flags[n] && similarIds.push(id));
        }
        const similarRows = similarIds.map((id) => indexByType.value.get(id)!);

        const named = async (entries: FittingIndexRow[]) =>
          Promise.all(
            entries.map(async (entry) => {
              const type = await getType(entry[0]).catch(() => undefined);
              return {
                typeID: entry[0],
                name: type ? pickLocale(type.name, lang.value) : String(entry[0]),
                meta: entry[3] ?? 0,
                group: pickLocale(marketGroups.get(entry[4])?.name, lang.value),
              };
            }),
          );

        const [variantList, similarList] = await Promise.all([
          named(variantsRows),
          named(similarRows),
        ]);
        variantList.sort((a, b) => a.meta - b.meta || a.name.localeCompare(b.name, lang.value));
        similarList.sort(
          (a, b) =>
            a.group.localeCompare(b.group, lang.value) || a.name.localeCompare(b.name, lang.value),
        );
        variants.value = variantList;
        similar.value = similarList;
      }
    }
    menu.show = true;
  };

  const onSelectRow = (kind: RackKind, index: number, event: MouseEvent) => {
    selected.value = [{ kind, index }];
    slotFilter.value = kind;
    if (!itemAt(fit.value, kind, index)) {
      openBrowser('modules');
      return;
    }
    openMenu(kind, index, event.clientX, event.clientY);
  };

  const menuSelectedEntries = computed(() =>
    selected.value
      .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
      .filter(
        (
          entry,
        ): entry is {
          slot: { kind: RackKind; index: number };
          item: NonNullable<typeof entry.item>;
        } => Boolean(entry.item),
      ),
  );

  const menuSameType = computed(() => {
    const items = menuSelectedEntries.value;
    return (
      items.length > 0 && items.every((entry) => entry.item.type_id === items[0]!.item.type_id)
    );
  });

  const supportsState = (item: { type_id: number }, state: State): boolean => {
    if (state === 'offline' || state === 'online') {
      return true;
    }
    if (state === 'active') {
      return caps.value?.activatable.has(item.type_id) ?? false;
    }
    return caps.value?.heatable.has(item.type_id) ?? false;
  };

  /** 变种/相似列表的单项：名字前带该装备的图标（默认样式） */
  const menuTypeOption = (variant: { typeID: number; name: string }) => ({
    label: variant.name,
    key: `variant:${variant.typeID}`,
    icon: () =>
      h('img', {
        src: getImageUrl({ id: variant.typeID, category: 'types', variation: 'icon', size: 32 }),
        alt: '',
        loading: 'lazy',
        draggable: false,
        style: 'width:24px;height:24px;display:block;',
      }),
  });

  const menuOptions = computed(() => {
    const items = menuSelectedEntries.value.map((entry) => entry.item);
    const options: {
      label: string;
      key: string;
      disabled?: boolean;
      children?: { label: string; key: string; icon?: () => VNodeChild }[];
    }[] = [];

    for (const state of ['online', 'active', 'overload', 'offline'] as State[]) {
      if (!items.every((item) => supportsState(item, state))) {
        continue;
      }
      const checked = items.every((item) => {
        if (state === 'online') {
          return item.state !== 'offline';
        }
        if (state === 'active') {
          return item.state === 'active' || item.state === 'overload';
        }
        return item.state === state;
      });
      options.push({
        label: `${stateLabels.value[state]}${checked ? ' ✓' : ''}`,
        key: `state:${state}`,
      });
    }

    if (items.length > 0 && items.every((item) => Boolean(item.charge))) {
      options.push({ label: i18n.t('fitting.window.removeCharge'), key: 'charge:remove' });
    }
    if (menuSameType.value && variants.value.length > 0) {
      options.push({
        label: i18n.t('fitting.window.variants'),
        key: 'variants',
        children: variants.value.map(menuTypeOption),
      });
    }
    if (menuSameType.value && similar.value.length > 0) {
      // 相似的范围较大，按市场分组放进子目录；只有一个分组时不再多套一层
      const byGroup = new Map<string, typeof similar.value>();
      for (const entry of similar.value) {
        const list = byGroup.get(entry.group) ?? [];
        list.push(entry);
        byGroup.set(entry.group, list);
      }
      options.push({
        label: i18n.t('fitting.window.similar'),
        key: 'similar',
        children:
          byGroup.size > 1
            ? [...byGroup].map(([group, entries]) => ({
                label: group || i18n.t('fitting.window.similarOther'),
                key: `similar-group:${group}`,
                children: entries.map(menuTypeOption),
              }))
            : similar.value.map(menuTypeOption),
      });
    }
    options.push({ label: i18n.t('fitting.window.unfit'), key: 'unfit' });
    if (mode.value === 'mobile' && menuSameType.value) {
      options.push({ label: i18n.t('fitting.window.chooseCharge'), key: 'charge:pick' });
    }
    return options;
  });

  const applyTypeToSelection = async (typeID: number) => {
    const entries = menuSelectedEntries.value;
    if (entries.length === 0) {
      return;
    }
    const dogma = await getTypeDogma(typeID);
    const attributes = new Map(
      (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
    let candidate = fit.value;
    for (const entry of entries) {
      candidate = setModule(candidate, entry.slot.kind, entry.slot.index, typeID, entry.item.state);
      if (entry.item.charge?.type_id) {
        const chargeType = await getType(entry.item.charge.type_id).catch(() => undefined);
        const chargeDogma = await getTypeDogma(entry.item.charge.type_id).catch(() => undefined);
        const size = chargeDogma?.dogmaAttributes.find((entry) => entry.attributeID === 128)?.value;
        if (chargeType && chargeFits({ attributes }, { groupID: chargeType.groupID, size })) {
          candidate = setCharge(
            candidate,
            entry.slot.kind,
            entry.slot.index,
            entry.item.charge.type_id,
          );
        }
      }
    }
    const blocked = await validateCandidate(candidate);
    if (blocked) {
      flash(violationText(blocked));
      return;
    }
    updateFit(() => candidate, 'variant');
  };

  const onMenuSelect = async (key: string) => {
    menu.show = false;
    if (key.startsWith('state:')) {
      applyStateToSlots(selected.value, key.slice(6) as State);
    } else if (key === 'charge:remove') {
      const keys = new Set(selected.value.map(slotKeyOf));
      updateFit(
        (current) => ({
          ...current,
          items: current.items.map((item) => {
            const key = `${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`;
            return keys.has(key) ? { ...item, charge: undefined } : item;
          }),
        }),
        'remove charge',
      );
    } else if (key === 'charge:pick') {
      openBrowser('charges');
    } else if (key === 'unfit') {
      updateFit(
        (current) =>
          selected.value.reduce((next, slot) => clearSlot(next, slot.kind, slot.index), current),
        'unfit module',
      );
      selected.value = [];
    } else if (key.startsWith('variant:')) {
      await applyTypeToSelection(Number(key.slice('variant:'.length)));
    }
  };
  return {
    onSlotActivate,
    clearSelection,
    onSlotInspect,
    onSlotDrop,
    onListDrop,
    onLooseDrop,
    onUnfitDrop,
    onMenuSlot,
    onSelectRow,
    menuOptions,
    onMenuSelect,
  };
}
