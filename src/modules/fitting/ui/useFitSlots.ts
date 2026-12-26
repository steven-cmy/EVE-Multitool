import { clientArtUrl } from '@/modules/fitting/ui/clientArt';
import type { FitItem } from '@/modules/fitting/domain/model';
import { planFill, type FillPlan } from '@/modules/fitting/domain/fillSlots';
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
import {
  canGroup,
  hasGroups,
  expandSlots,
  groupAll,
  groupOf,
  groupSlots,
  ungroupAll,
} from '@/modules/fitting/domain/weaponGroups';
import type { State } from '@eveshipfit/dogma-engine';
import type { SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import {
  getTypeDogma,
  loadAbyssalBases,
  getMarketGroupMap,
  type SdeMarketGroup,
  type FittingIndexRow,
  getType,
  getGroup,
  pickLocale,
  META_LEVEL_COLUMN,
} from '@/core/sde';
import { menuLists, slotBuckets } from '@/modules/fitting/domain/menuLists';
import { compareMeta } from '@/modules/fitting/domain/metaSort';
import {
  commonChargeGroups,
  groupCharges,
  usableCharges,
  type ChargeCandidate,
  type ChargeModule,
} from '@/modules/fitting/domain/chargeMenu';
import { shipAllowed } from '@/modules/fitting/domain/shipFilter';
import type { DropdownOption } from 'naive-ui';
import { computed, h, ref, shallowRef } from 'vue';
import { getImageUrl } from '@/core/images';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useSkillImpact } from '@/modules/fitting/ui/useSkillImpact';
import { useFitView } from '@/modules/fitting/ui/useFitView';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitCharges } from '@/modules/fitting/ui/useFitCharges';
import { useFitMutation } from '@/modules/fitting/ui/useFitMutation';

export type FitSlotsDeps = Pick<ReturnType<typeof useSkillImpact>, 'openSkills'> &
  Pick<ReturnType<typeof useFitView>, 'weaponTypes'> &
  Pick<
    ReturnType<typeof useFitBase>,
    | 'selected'
    | 'targetSlot'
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
    | 'typeName'
  > &
  Pick<ReturnType<typeof useFitView>, 'caps' | 'browserShip'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitInfo>, 'counts' | 'rackTitles' | 'stateLabels'> &
  Pick<
    ReturnType<typeof useFitPlace>,
    'openBrowser' | 'slotKindOf' | 'placeModule' | 'validateCandidate' | 'violationsOf'
  > &
  Pick<
    ReturnType<typeof useFitCharges>,
    'chargeSpecOf' | 'groupsOf' | 'applyChargeToAll' | 'chargeModules'
  > &
  Pick<ReturnType<typeof useFitMutation>, 'mutationOptions' | 'onMutationSelect'>;

export function useFitSlots(deps: FitSlotsDeps) {
  const {
    selected,
    targetSlot,
    weaponTypes,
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
    typeName,
    caps,
    browserShip,
    updateFit,
    counts,
    rackTitles,
    stateLabels,
    openBrowser,
    slotKindOf,
    placeModule,
    validateCandidate,
    violationsOf,
    chargeSpecOf,
    groupsOf,
    applyChargeToAll,
    chargeModules,
    mutationOptions,
    onMutationSelect,
    openSkills,
  } = deps;
  const slotKeyOf = (slot: { kind: RackKind; index: number }) => `${slot.kind}-${slot.index}`;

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
  /** 单个装备的开关状态不进历史；整组操作（record）记一步，方便撤销 */
  const applyStateToSlots = (
    slots: { kind: RackKind; index: number }[],
    next: State,
    record = false,
  ) => {
    const entries = expandSlots(fit.value, slots)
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
      { recordHistory: record },
    );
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

  /** 打开装备浏览器，只看这类槽位；接下来选的装备装到这个空槽 */
  const browseSlot = (kind: RackKind, index: number) => {
    targetSlot.value = { kind, index };
    slotFilter.value = kind;
    openBrowser('modules');
    if (mode.value !== 'desktop') {
      showBrowser.value = true;
    }
  };

  /** 左键（和游戏的模拟装配一样）：切换状态，Shift 反向；空槽打开装备浏览器 */
  const onSlotActivate = (kind: RackKind, index: number, event: MouseEvent) => {
    const item = itemAt(fit.value, kind, index);
    if (!item) {
      browseSlot(kind, index);
      return;
    }
    applyStateToSlots([{ kind, index }], nextStateFor(item, event.shiftKey));
  };

  /** 悬停按钮的电源：离线 ↔ 在线（能开启的直接开启） */
  const onSlotPower = (kind: RackKind, index: number) => {
    const item = itemAt(fit.value, kind, index);
    if (!item) {
      return;
    }
    const on: State =
      kind !== 'service' && caps.value?.activatable.has(item.type_id) ? 'active' : 'online';
    applyStateToSlots([{ kind, index }], item.state === 'offline' ? on : 'offline');
  };

  /** 卸下弹药：分组的武器整组卸 */
  const removeCharges = (targets: { kind: RackKind; index: number }[]) => {
    const keys = new Set(expandSlots(fit.value, targets).map(slotKeyOf));
    updateFit(
      (current) => ({
        ...current,
        items: current.items.map((item) =>
          'index' in item.slot && keys.has(`${item.slot.type}-${item.slot.index}`)
            ? { ...item, charge: undefined }
            : item,
        ),
      }),
      'remove charge',
    );
  };

  const onSlotUnload = (kind: RackKind, index: number) => removeCharges([{ kind, index }]);

  /** 高槽旁的开关：还有能分组的就全部分组，否则全部取消 */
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
        updateFit(
          (current) =>
            groupSlots(current, kind, index).reduce(
              (next, slot) => setCharge(next, slot.kind, slot.index, payload.typeID),
              current,
            ),
          'load charge',
        );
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
    // 列表模式 Ctrl+拖到空槽：复制一件（状态、弹药、突变属性一起复制）
    if (payload.copy && !itemAt(fit.value, kind, index)) {
      const source = itemAt(fit.value, fromKind, fromIndex);
      if (source) {
        updateFit(
          (current) => ({
            ...current,
            items: [
              ...current.items,
              { ...source, slot: { type: kind, index } as typeof source.slot },
            ],
          }),
          'copy module',
        );
      }
      return;
    }
    // 同类型槽位：目标有装备就交换，目标为空就移动（状态和弹药一起走）
    updateFit((current) => swapSlots(current, fromKind, fromIndex, kind, index), 'swap module');
  };

  const onListDrop = (kind: RackKind, index: number, payload: unknown) => {
    void onSlotDrop(kind, index, payload as SlotDropPayload);
  };

  /** 同型装备所在的槽位（列表模式 Alt+点击 / Alt+双击用） */
  const sameTypeSlots = (kind: RackKind, index: number) => {
    const item = itemAt(fit.value, kind, index);
    if (!item) {
      return [];
    }
    return fit.value.items
      .filter(
        (entry) =>
          entry.type_id === item.type_id && entry.slot.type === kind && 'index' in entry.slot,
      )
      .map((entry) => ({ kind, index: (entry.slot as { index: number }).index }));
  };

  /**
   * 列表模式点状态列（按 PyFa）：左键在 在线 ↔ 开启 之间切换（离线 → 在线、超载 → 开启），
   * 右键超载，Ctrl / 中键离线；Alt 作用于全部同型装备，点在选中行上作用于全部选中行。
   */
  const onListState = (
    kind: RackKind,
    index: number,
    click: 'left' | 'right' | 'ctrl',
    alt: boolean,
  ) => {
    const item = itemAt(fit.value, kind, index);
    if (!item || kind === 'subsystem') {
      return;
    }
    let next: State;
    if (click === 'right') {
      next = 'overload';
    } else if (click === 'ctrl') {
      next = 'offline';
    } else if (item.state === 'online') {
      next = caps.value?.activatable.has(item.type_id) ? 'active' : 'offline';
    } else if (item.state === 'active') {
      next = 'online';
    } else {
      // 离线 → 在线，超载 → 开启
      next = item.state === 'overload' ? 'active' : 'online';
    }
    applyStateToSlots(alt ? sameTypeSlots(kind, index) : [{ kind, index }], next);
  };

  /** 移除装备（列表双击、Delete 键、悬停按钮）；Alt 时同型全部，分组的武器整组 */
  const onListRemove = (slots: { kind: RackKind; index: number }[], alt = false) => {
    const targets = expandSlots(
      fit.value,
      alt && slots.length === 1 ? sameTypeSlots(slots[0]!.kind, slots[0]!.index) : slots,
    );
    const keys = new Set(
      targets.filter((slot) => itemAt(fit.value, slot.kind, slot.index)).map(slotKeyOf),
    );
    if (keys.size === 0) {
      return;
    }
    updateFit(
      (current) => ({
        ...current,
        items: current.items.filter(
          (item) =>
            !('index' in item.slot) ||
            !keys.has(`${item.slot.type}-${(item.slot as { index: number }).index}`),
        ),
      }),
      'unfit module',
    );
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
    onListRemove([{ kind: payload.fromKind, index: payload.fromIndex }]);
  };

  type Lists = { variants: typeof variants.value; similar: typeof similar.value };

  /** 变种/相似、弹药是否还在计算中 */
  const listsLoading = ref(false);
  const chargesLoading = ref(false);
  const charges = shallowRef<ChargeCandidate[]>([]);
  /** 每次右键递增；过期的结果丢弃 */
  let menuRequest = 0;
  let chargeGroupNames = new Map<number, string>();
  const listCache = new Map<string, Lists>();
  let buckets:
    | { source: Map<number, FittingIndexRow>; bySlot: Map<number | undefined, FittingIndexRow[]> }
    | undefined;

  const selectionEntries = () =>
    selected.value
      .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
      .filter(
        (
          entry,
        ): entry is {
          slot: { kind: RackKind; index: number };
          item: NonNullable<typeof entry.item>;
        } => Boolean(entry.item),
      );

  /** 内存里没有名字的 typeID 返回 undefined */
  const knownName = (typeID: number): string | undefined => {
    const name = typeName(typeID);
    return name === String(typeID) ? undefined : name;
  };

  /** 缺名字的条目并发查询，查到一个填一个；返回是否有缺失 */
  const fillNames = async (
    entries: { typeID: number; name: string }[],
    onName: () => void,
  ): Promise<boolean> => {
    const missing = entries.filter((entry) => knownName(entry.typeID) === undefined);
    await Promise.all(
      missing.map(async (entry) => {
        const type = await getType(entry.typeID).catch(() => undefined);
        if (type) {
          entry.name = pickLocale(type.name, lang.value);
          onName();
        }
      }),
    );
    return missing.length > 0;
  };

  const sortLists = (lists: Lists): Lists => {
    const byMeta = compareMeta(lang.value);
    return {
      variants: [...lists.variants].sort(byMeta),
      similar: [...lists.similar].sort(
        (a, b) => a.group.localeCompare(b.group, lang.value) || byMeta(a, b),
      ),
    };
  };

  const loadLists = async (request: number, kind: RackKind, typeID: number) => {
    const row = indexByType.value.get(typeID);
    if (!row) {
      return;
    }
    const current = () => request === menuRequest && menu.show;
    const publish = (lists: Lists) => {
      if (current()) {
        variants.value = lists.variants;
        similar.value = lists.similar;
      }
    };
    const ship = browserShip.value;
    const cacheKey = [typeID, ship?.typeID, ship?.rigSize, kind, lang.value].join(':');
    const cached = listCache.get(cacheKey);
    if (cached) {
      publish(cached);
      return;
    }
    listsLoading.value = true;
    try {
      const [bases, marketGroups] = await Promise.all([
        loadAbyssalBases().catch(() => new Map<number, number[]>()),
        getMarketGroupMap().catch(() => new Map<number, SdeMarketGroup>()),
      ]);
      if (!current()) {
        return;
      }
      if (buckets?.source !== indexByType.value) {
        buckets = { source: indexByType.value, bySlot: slotBuckets(indexByType.value.values()) };
      }
      const ids = menuLists({
        row,
        rows: buckets.bySlot.get(row[5]) ?? [],
        abyssalBases: bases,
        marketParent: new Map([...marketGroups].map(([id, group]) => [id, group.parentGroupID])),
        allowed: (entry) => shipAllowed(entry as FittingIndexRow, ship, kind),
      });
      const named = (id: number) => {
        const entry = indexByType.value.get(id)!;
        return {
          typeID: id,
          name: typeName(id),
          meta: entry[3] ?? 0,
          metaLevel: entry[META_LEVEL_COLUMN],
          group: pickLocale(marketGroups.get(entry[4])?.name, lang.value),
        };
      };
      const lists: Lists = { variants: ids.variants.map(named), similar: ids.similar.map(named) };
      publish(sortLists(lists));
      listsLoading.value = false;
      const renamed = await fillNames([...lists.variants, ...lists.similar], () => {
        publish({ variants: [...lists.variants], similar: [...lists.similar] });
      });
      const sorted = sortLists(lists);
      listCache.set(cacheKey, sorted);
      if (renamed) {
        publish(sorted);
      }
    } finally {
      if (request === menuRequest) {
        listsLoading.value = false;
      }
    }
  };

  /** 选中的装备全部能装弹药时返回它们的弹药组和尺寸 */
  const selectedChargeModules = (): ChargeModule[] | undefined => {
    const byType = new Map(chargeModules.value.map((entry) => [entry.typeID, entry]));
    const modules = selectionEntries().map((entry) => byType.get(entry.item.type_id));
    return modules.length > 0 && modules.every((entry) => entry !== undefined)
      ? (modules as ChargeModule[])
      : undefined;
  };

  const loadCharges = async (request: number, modules: ChargeModule[]) => {
    const groups = new Set(commonChargeGroups(modules));
    const rows = [...indexByType.value.values()].filter(
      (row) => row[1] === 8 && groups.has(row[2]),
    );
    if (rows.length === 0) {
      return;
    }
    const current = () => request === menuRequest && menu.show;
    chargesLoading.value = true;
    try {
      // 第 12 列是变种家族的基础物品：二级、势力弹药归到基础弹药的物品组
      const useGroupOf = (row: FittingIndexRow) =>
        indexByType.value.get(row[12] ?? row[0])?.[2] ?? row[2];
      chargeGroupNames = new Map(
        await Promise.all(
          [...new Set(rows.map(useGroupOf))].map(async (id) => {
            const group = await getGroup(id).catch(() => undefined);
            return [id, group ? pickLocale(group.name, lang.value) : ''] as const;
          }),
        ),
      );
      const candidates: ChargeCandidate[] = await Promise.all(
        rows.map(async (row) => {
          const dogma = await getTypeDogma(row[0]).catch(() => undefined);
          const attribute = (id: number) =>
            dogma?.dogmaAttributes.find((entry) => entry.attributeID === id)?.value;
          return {
            typeID: row[0],
            groupID: row[2],
            name: typeName(row[0]),
            meta: row[3] ?? 0,
            metaLevel: row[META_LEVEL_COLUMN],
            useGroup: useGroupOf(row),
            size: attribute(128),
            rangeMultiplier: attribute(120),
            falloffMultiplier: attribute(517),
            velocity: attribute(37),
            flightTime: attribute(281),
          };
        }),
      );
      const usable = usableCharges(modules, candidates, lang.value);
      if (!current()) {
        return;
      }
      charges.value = usable;
      chargesLoading.value = false;
      const renamed = await fillNames(usable, () => {
        if (current()) charges.value = [...usable];
      });
      if (renamed && current()) {
        charges.value = usableCharges(modules, usable, lang.value);
      }
    } finally {
      if (request === menuRequest) {
        chargesLoading.value = false;
      }
    }
  };

  /** “填满空槽”能加几件；一件也加不了（例如只能装一个的装备）就不出这一项 */
  const fill = shallowRef<FillPlan>();
  const loadFill = async (request: number, kind: RackKind, source: FitItem) => {
    const total = counts.value[kind];
    const plan = await planFill(fit.value, kind, source, total, violationsOf).catch(
      () => undefined,
    );
    if (request === menuRequest) {
      fill.value = plan;
    }
  };

  /** 先弹出菜单，变种/相似/弹药随后异步填入 */
  const showMenu = async (kind: RackKind, index: number, x: number, y: number) => {
    const entries = selectionEntries();
    if (entries.length === 0) {
      return;
    }
    const request = ++menuRequest;
    fill.value = undefined;
    variants.value = [];
    similar.value = [];
    charges.value = [];
    listsLoading.value = false;
    chargesLoading.value = false;
    menu.kind = kind;
    menu.index = index;
    menu.x = x;
    menu.y = y;
    menu.show = true;

    const tasks: Promise<void>[] = [];
    const first = entries[0]!.item;
    if (entries.every((entry) => entry.item.type_id === first.type_id)) {
      tasks.push(loadLists(request, kind, first.type_id), loadFill(request, kind, first));
    }
    const modules = selectedChargeModules();
    if (modules) {
      tasks.push(loadCharges(request, modules));
    }
    await Promise.all(tasks);
  };

  /** 菜单是从槽位组记号打开的：状态项只要组里有装备支持就列出 */
  const rackMenu = ref(false);

  /** 左键记号：装备浏览器只看这类槽位 */
  const onRackFilter = (kind: RackKind) => {
    targetSlot.value = undefined;
    selected.value = [];
    slotFilter.value = kind;
    openBrowser('modules');
    if (mode.value !== 'desktop') {
      showBrowser.value = true;
    }
  };

  /** 右键记号：选中整组装备后打开同一个菜单，每项操作算一步撤销 */
  const onMenuRack = async (kind: RackKind, at: { clientX: number; clientY: number }) => {
    selected.value = Array.from({ length: counts.value[kind] }, (_, index) => ({
      kind,
      index,
    })).filter((slot) => itemAt(fit.value, slot.kind, slot.index));
    rackMenu.value = true;
    await showMenu(kind, selected.value[0]?.index ?? 0, at.clientX, at.clientY);
  };

  /** 右键：操作这件装备（分组的武器是整组）；按住 Alt 操作全部同型 */
  const onMenuSlot = async (kind: RackKind, index: number, event: MouseEvent) => {
    rackMenu.value = false;
    selected.value = event.altKey ? sameTypeSlots(kind, index) : groupSlots(fit.value, kind, index);
    await showMenu(kind, index, event.clientX, event.clientY);
  };

  const onSelectRow = (kind: RackKind, index: number, event: MouseEvent) => {
    rackMenu.value = false;
    if (!itemAt(fit.value, kind, index)) {
      browseSlot(kind, index);
      return;
    }
    targetSlot.value = undefined;
    slotFilter.value = kind;
    selected.value = groupSlots(fit.value, kind, index);
    void showMenu(kind, index, event.clientX, event.clientY);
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

  /** 变种/相似/弹药列表的单项：名字前带该物品的图标（默认样式） */
  const menuTypeOption = (
    variant: { typeID: number; name: string },
    prefix = 'variant',
    checked = false,
  ) => ({
    label: `${variant.name}${checked ? ' ✓' : ''}`,
    key: `${prefix}:${variant.typeID}`,
    icon: () =>
      h('img', {
        src: getImageUrl({ id: variant.typeID, category: 'types', variation: 'icon', size: 32 }),
        alt: '',
        loading: 'lazy',
        draggable: false,
        style: 'width:24px;height:24px;display:block;',
      }),
  });

  const loadingChild = (name: string): DropdownOption[] => [
    { label: i18n.t('fitting.window.menuLoading'), key: `loading:${name}`, disabled: true },
  ];

  const stateOption = (items: { type_id: number; state: State }[]): DropdownOption | undefined => {
    const children = (['online', 'active', 'overload', 'offline'] as State[])
      .filter((state) =>
        items[rackMenu.value ? 'some' : 'every']((item) => supportsState(item, state)),
      )
      .map((state) => ({
        label: `${stateLabels.value[state]}${items.every((item) => item.state === state) ? ' ✓' : ''}`,
        key: `state:${state}`,
      }));
    if (items.length === 0 || children.length === 0) {
      return undefined;
    }
    const current = items.every((item) => item.state === items[0]!.state)
      ? stateLabels.value[items[0]!.state]
      : i18n.t('fitting.window.stateMixed');
    return {
      label: i18n.t('fitting.window.stateMenu', { state: current }),
      key: 'state',
      children,
    };
  };

  const chargeOption = (items: { charge?: { type_id: number } }[]): DropdownOption | undefined => {
    if (!selectedChargeModules()) {
      return undefined;
    }
    const loaded = items.some((item) => Boolean(item.charge));
    if (!loaded && !chargesLoading.value && charges.value.length === 0) {
      return undefined;
    }
    const children: DropdownOption[] = [];
    if (loaded) {
      children.push({ label: i18n.t('fitting.window.removeCharge'), key: 'charge:remove' });
    }
    const option = (charge: ChargeCandidate) =>
      menuTypeOption(
        charge,
        'charge-load',
        items.every((item) => item.charge?.type_id === charge.typeID),
      );
    const groups = groupCharges(charges.value);
    if (chargesLoading.value) {
      children.push(...loadingChild('charges'));
    } else if (groups) {
      children.push(
        ...groups.map((entry) => ({
          label: chargeGroupNames.get(entry.id) || i18n.t('fitting.window.similarOther'),
          key: `charge-group:${entry.id}`,
          children: entry.charges.map(option),
        })),
      );
    } else {
      children.push(...charges.value.map(option));
    }
    return { label: i18n.t('fitting.window.chargeMenu'), key: 'charges', children };
  };

  const similarChildren = (): DropdownOption[] => {
    // 相似的范围较大，按市场分组放进子目录；只有一个分组时不再多套一层
    const byGroup = new Map<string, typeof similar.value>();
    for (const entry of similar.value) {
      const list = byGroup.get(entry.group) ?? [];
      list.push(entry);
      byGroup.set(entry.group, list);
    }
    return byGroup.size > 1
      ? [...byGroup].map(([group, entries]) => ({
          label: group || i18n.t('fitting.window.similarOther'),
          key: `similar-group:${group}`,
          children: entries.map((entry) => menuTypeOption(entry)),
        }))
      : similar.value.map((entry) => menuTypeOption(entry));
  };

  /** 分组菜单项，图标用客户端的 */
  const groupOption = (key: string, label: string, art: string): DropdownOption => ({
    label: i18n.t(`fitting.window.${label}`),
    key,
    icon: () =>
      h('img', { src: clientArtUrl(art), alt: '', style: 'width:20px;height:20px;display:block;' }),
  });

  /** 选中的装备在 fit.items 里的位置 */
  const menuTargets = (): number[] =>
    menuSelectedEntries.value.map((entry) => fit.value.items.indexOf(entry.item));

  const menuOptions = computed(() => {
    const items = menuSelectedEntries.value.map((entry) => entry.item);
    const options: DropdownOption[] = [];
    const state = stateOption(items);
    if (state) {
      options.push(state);
    }
    const charge = chargeOption(items);
    if (charge) {
      options.push(charge);
    }
    if (menuSameType.value && (listsLoading.value || variants.value.length > 0)) {
      options.push({
        label: i18n.t('fitting.window.variants'),
        key: 'variants',
        children: listsLoading.value
          ? loadingChild('variants')
          : variants.value.map((entry) => menuTypeOption(entry)),
      });
    }
    if (menuSameType.value && (listsLoading.value || similar.value.length > 0)) {
      options.push({
        label: i18n.t('fitting.window.similar'),
        key: 'similar',
        children: listsLoading.value ? loadingChild('similar') : similarChildren(),
      });
    }
    options.push(...mutationOptions(menuTargets()));
    if (menuSameType.value && !rackMenu.value) {
      options.push({ label: i18n.t('fitting.skillImpact.title'), key: 'skills' });
    }
    const same = menuSameType.value ? sameTypeSlots(menu.kind, menu.index).length : 0;
    if (same > items.length) {
      options.push({
        label: i18n.t('fitting.window.allSameType', { count: same }),
        key: 'same-type',
      });
    }
    // 只有高槽能分组：整组操作放在高槽记号的菜单里
    if (rackMenu.value && menu.kind === 'high') {
      if (canGroup(fit.value, weaponTypes.value)) {
        options.push(groupOption('group-all', 'groupAll', '73_16_252'));
      }
      if (hasGroups(fit.value)) {
        options.push(groupOption('ungroup-all', 'ungroupAll', '73_16_251'));
      }
    }
    if (fill.value?.added && fill.value.base === fit.value) {
      options.push({
        label: i18n.t('fitting.window.fillSlots', { count: fill.value.added }),
        key: 'fill',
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
    const groups = new Map(entries.map((entry) => [slotKeyOf(entry.slot), groupOf(entry.item)]));
    candidate = {
      ...candidate,
      items: candidate.items.map((item) => {
        const group =
          'index' in item.slot ? groups.get(`${item.slot.type}-${item.slot.index}`) : undefined;
        return group === undefined ? item : { ...item, weaponGroup: group };
      }),
    };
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
      applyStateToSlots(selected.value, key.slice(6) as State, rackMenu.value);
    } else if (key === 'charge:remove') {
      removeCharges(selected.value);
    } else if (key.startsWith('charge-load:')) {
      const chargeID = Number(key.slice('charge-load:'.length));
      updateFit(
        (current) =>
          menuSelectedEntries.value.reduce(
            (next, entry) => setCharge(next, entry.slot.kind, entry.slot.index, chargeID),
            current,
          ),
        'load charge',
      );
    } else if (key === 'charge:pick') {
      targetSlot.value = selected.value[0];
      openBrowser('charges');
    } else if (key === 'skills') {
      openSkills({ kind: menu.kind, index: menu.index });
    } else if (key === 'same-type') {
      selected.value = sameTypeSlots(menu.kind, menu.index);
      await showMenu(menu.kind, menu.index, menu.x, menu.y);
    } else if (key === 'group-all') {
      updateFit((current) => groupAll(current, weaponTypes.value), 'weapon groups');
    } else if (key === 'ungroup-all') {
      updateFit(ungroupAll, 'weapon groups');
    } else if (key === 'fill') {
      const plan = fill.value;
      if (plan && plan.base === fit.value) {
        updateFit(() => plan.fit, 'fill slots');
      }
    } else if (key === 'unfit') {
      updateFit(
        (current) =>
          selected.value.reduce((next, slot) => clearSlot(next, slot.kind, slot.index), current),
        'unfit module',
      );
    } else if (key.startsWith('variant:')) {
      await applyTypeToSelection(Number(key.slice('variant:'.length)));
    } else if (key.startsWith('mutation:')) {
      await onMutationSelect(menuTargets(), key);
    }
  };
  return {
    onSlotActivate,
    onSlotPower,
    onSlotUnload,
    onSlotDrop,
    onListDrop,
    onListState,
    onListRemove,
    onListBrowse: browseSlot,
    onLooseDrop,
    onUnfitDrop,
    onMenuSlot,
    onMenuRack,
    onRackFilter,
    onSelectRow,
    menuOptions,
    onMenuSelect,
  };
}
