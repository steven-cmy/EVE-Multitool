import i18n from '@/core/i18n';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import type { RackKind } from './model';
import {
  NO_EXPORT_DETAILS,
  formatMutatedValue,
  type ExportDetails,
  type MutationDetails,
} from './exportDetails';

const slotIndex = (item: FitItem): number => ('index' in item.slot ? Number(item.slot.index) : 0);

export interface XmlHardware {
  slot: string;
  type: string;
  quantity: number;
  mutation?: XmlMutation;
}

/** 突变装备的原版装备名、突变质体名，和按 dogma 名记的突变后数值 */
export interface XmlMutation {
  base: string;
  mutaplasmid?: string;
  attributes: { name: string; value: number }[];
}

export interface XmlFitting {
  name: string;
  ship: string;
  hardware: XmlHardware[];
}

/** 读 base_type / mutated_attrs（`cpu 30, damageMultiplier 1.12`）；缺少任一项时不算突变 */
function xmlMutation(hardware: Element): XmlMutation | undefined {
  const base = hardware.getAttribute('base_type');
  const attributes = (hardware.getAttribute('mutated_attrs') ?? '')
    .split(',')
    .map((entry) => /^(\S+)\s+(\S+)$/.exec(entry.trim()))
    .flatMap((match) => {
      const value = Number(match?.[2]);
      return match && Number.isFinite(value) ? [{ name: match[1]!, value }] : [];
    });
  const mutaplasmid = hardware.getAttribute('mutaplasmid') ?? undefined;
  return base && attributes.length > 0 ? { base, mutaplasmid, attributes } : undefined;
}

/** 解析 EVE 官方 XML fitting；只取第一个 <fitting>，多 fitting 时由调用方决定。 */
export function parseFittingXml(xml: string): XmlFitting[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error(i18n.global.t('fitting.errors.xmlInvalid'));
  }
  return [...doc.querySelectorAll('fitting')].map((fitting) => ({
    name: fitting.getAttribute('name') ?? '',
    ship: fitting.querySelector('shipType')?.getAttribute('value') ?? '',
    hardware: [...fitting.querySelectorAll('hardware')].map((hardware) => ({
      slot: hardware.getAttribute('slot') ?? '',
      type: hardware.getAttribute('type') ?? '',
      quantity: Math.max(1, Number(hardware.getAttribute('qty') ?? '1') || 1),
      mutation: xmlMutation(hardware),
    })),
  }));
}

const RACK_SLOT: Record<string, RackKind> = {
  low: 'low',
  med: 'medium',
  medium: 'medium',
  hi: 'high',
  high: 'high',
  rig: 'rig',
  subsystem: 'subsystem',
  service: 'service',
};

/** 把 XML hardware 解析成槽位；type 名称由调用方解析成 typeID。 */
export function xmlSlots(fitting: XmlFitting): {
  name: string;
  shipName: string;
  items: {
    slot: string;
    typeName: string;
    quantity: number;
    kind?: RackKind;
    index?: number;
    special?: 'cargo' | 'drone' | 'fighter';
    mutation?: XmlMutation;
  }[];
} {
  return {
    name: fitting.name,
    shipName: fitting.ship,
    items: fitting.hardware.map((entry) => {
      const match = /^(low|med|medium|hi|high|rig|subsystem|service)\s+slot\s+(\d+)$/i.exec(entry.slot);
      if (match) {
        return {
          slot: entry.slot,
          typeName: entry.type,
          quantity: entry.quantity,
          kind: RACK_SLOT[match[1]!.toLowerCase()],
          index: Number(match[2]),
          mutation: entry.mutation,
        };
      }
      const special = /^cargo/i.test(entry.slot)
        ? 'cargo'
        : /^drone/i.test(entry.slot)
          ? 'drone'
          : /^fighter/i.test(entry.slot)
            ? 'fighter'
            : undefined;
      return {
        slot: entry.slot,
        typeName: entry.type,
        quantity: entry.quantity,
        special,
        mutation: entry.mutation,
      };
    }),
  };
}

/**
 * 构建官方 XML fitting 文本（写法和 PyFa 一致）：
 * - 装备按槽位写 `<hardware slot="low slot 0" .../>`；子系统按子系统槽位排。
 * - 装填的弹药不写在槽位上（游戏只认每个槽位一件装备），按装填数量合并进货柜。
 * - 激活的脑插 / 增效剂没有对应的槽位写法，也写进货柜（和 ESI 导出一致），重新导入时会自动激活。
 * - 突变装备写深渊装备名，并带 base_type / mutaplasmid / mutated_attrs。
 */
export function buildFittingXml(
  fit: Fit,
  name: string,
  nameOf: (id: number) => string,
  details: ExportDetails = NO_EXPORT_DETAILS,
): string {
  const hardware: string[] = [];
  const racks: { kind: RackKind; label: string }[] = [
    { kind: 'low', label: 'low' },
    { kind: 'medium', label: 'med' },
    { kind: 'high', label: 'hi' },
    { kind: 'rig', label: 'rig' },
    { kind: 'subsystem', label: 'subsystem' },
    { kind: 'service', label: 'service' },
  ];
  const cargo = new Map<number, number>();
  const mutated = (mutation: MutationDetails | undefined): string =>
    mutation
      ? ` base_type="${escapeXml(nameOf(mutation.base))}" mutaplasmid="${escapeXml(nameOf(mutation.mutaplasmid))}" mutated_attrs="${escapeXml(mutation.attributes.map((entry) => `${entry.name} ${formatMutatedValue(entry.value)}`).join(', '))}"`
      : '';
  const addCargo = (typeID: number, quantity: number) =>
    cargo.set(typeID, (cargo.get(typeID) ?? 0) + quantity);
  for (const rack of racks) {
    fit.items
      .filter((item) => item.slot.type === rack.kind && 'index' in item.slot)
      .sort((a, b) => slotIndex(a) - slotIndex(b))
      .forEach((item) => {
        hardware.push(
          `<hardware slot="${rack.label} slot ${slotIndex(item)}" type="${escapeXml(nameOf(item.type_id))}"${mutated(details.mutation(item))}/>`,
        );
        if (item.charge) {
          addCargo(item.charge.type_id, details.chargesLoaded(item));
        }
      });
  }
  for (const item of fit.items) {
    if (item.slot.type === 'drone_bay' || item.slot.type === 'fighter_bay') {
      const slot = item.slot.type === 'drone_bay' ? 'drone bay' : 'fighter bay';
      hardware.push(
        `<hardware slot="${slot}" type="${escapeXml(nameOf(item.type_id))}" qty="${item.quantity ?? 1}"${mutated(details.mutation(item))}/>`,
      );
    } else if (['cargo', 'implant', 'booster'].includes(item.slot.type)) {
      addCargo(item.type_id, item.quantity ?? 1);
    }
  }
  for (const [typeID, quantity] of cargo) {
    hardware.push(`<hardware slot="cargo" type="${escapeXml(nameOf(typeID))}" qty="${quantity}"/>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<fittings>\n  <fitting name="${escapeXml(name)}">\n    <description value=""/>\n    <shipType value="${escapeXml(nameOf(fit.ship.type_id))}"/>\n${hardware.map((line) => `    ${line}`).join('\n')}\n  </fitting>\n</fittings>\n`;
}

const escapeXml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!,
  );

/**
 * DNA：`船:子系统;1:装备;数量:...:无人机;数量:舰载机;数量:弹药;数量::`（写法和 PyFa 一致）。
 * - 子系统放最前面并按槽位排序（游戏在意这个顺序）。
 * - 同类装备合并数量；装填的弹药按装填数量计入弹药。
 * - 货柜只写弹药：DNA 没有槽位信息，游戏会把货柜里的装备当成装上的，保存时出错。
 * - 不带 `fitting:` 前缀（那是聊天链接 `<url=fitting:...>` 的一部分）。
 */
export function buildDna(fit: Fit, details: ExportDetails = NO_EXPORT_DETAILS): string {
  const parts: string[] = [String(fit.ship.type_id)];
  const inRack = (kind: RackKind) =>
    fit.items
      .filter((item) => item.slot.type === kind && 'index' in item.slot)
      .sort((a, b) => slotIndex(a) - slotIndex(b));
  for (const item of inRack('subsystem')) {
    parts.push(`${item.type_id};1`);
  }
  const modules = new Map<number, number>();
  const charges = new Map<number, number>();
  const add = (map: Map<number, number>, typeID: number, quantity: number) =>
    map.set(typeID, (map.get(typeID) ?? 0) + quantity);
  for (const kind of ['high', 'medium', 'low', 'rig', 'service'] as const) {
    for (const item of inRack(kind)) {
      add(modules, item.type_id, 1);
      if (item.charge) {
        add(charges, item.charge.type_id, details.chargesLoaded(item));
      }
    }
  }
  for (const [typeID, quantity] of modules) {
    parts.push(`${typeID};${quantity}`);
  }
  for (const bay of ['drone_bay', 'fighter_bay'] as const) {
    for (const item of fit.items.filter((entry) => entry.slot.type === bay)) {
      parts.push(`${item.type_id};${item.quantity ?? 1}`);
    }
  }
  for (const item of fit.items) {
    if (item.slot.type === 'cargo' && details.isCharge(item.type_id)) {
      add(charges, item.type_id, item.quantity ?? 1);
    }
  }
  for (const [typeID, quantity] of charges) {
    parts.push(`${typeID};${quantity}`);
  }
  return `${parts.join(':')}::`;
}
