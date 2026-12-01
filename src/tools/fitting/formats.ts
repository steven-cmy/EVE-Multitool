import i18n from '@/i18n';
import type { Fit, FitItem, State } from '@eveshipfit/dogma-engine';
import type { RackKind } from './model';

const slotIndex = (item: FitItem): number =>
  'index' in item.slot ? Number(item.slot.index) : 0;

export interface XmlHardware {
  slot: string;
  type: string;
  quantity: number;
}

export interface XmlFitting {
  name: string;
  ship: string;
  hardware: XmlHardware[];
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
};

export interface ImportedXmlItem {
  typeID: number;
  slotType: 'rack' | 'cargo' | 'drone' | 'fighter';
  kind?: RackKind;
  index?: number;
  quantity: number;
  state: State;
}

/** 把 XML hardware 解析成槽位；type 名称由调用方解析成 typeID。 */
export function xmlSlots(fitting: XmlFitting): {
  name: string;
  shipName: string;
  items: { slot: string; typeName: string; quantity: number; kind?: RackKind; index?: number; special?: 'cargo' | 'drone' | 'fighter' }[];
} {
  return {
    name: fitting.name,
    shipName: fitting.ship,
    items: fitting.hardware.map((entry) => {
      const match = /^(low|med|medium|hi|high|rig|subsystem)\s+slot\s+(\d+)$/i.exec(entry.slot);
      if (match) {
        return {
          slot: entry.slot,
          typeName: entry.type,
          quantity: entry.quantity,
          kind: RACK_SLOT[match[1]!.toLowerCase()],
          index: Number(match[2]),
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
      };
    }),
  };
}

/** 构建官方 XML fitting 文本。 */
export function buildFittingXml(fit: Fit, name: string, nameOf: (id: number) => string): string {
  const hardware: string[] = [];
  const racks: { kind: RackKind; label: string }[] = [
    { kind: 'low', label: 'low' },
    { kind: 'medium', label: 'med' },
    { kind: 'high', label: 'hi' },
    { kind: 'rig', label: 'rig' },
    { kind: 'subsystem', label: 'subsystem' },
  ];
  for (const rack of racks) {
    fit.items
      .filter((item) => item.slot.type === rack.kind && 'index' in item.slot)
      .sort((a, b) => slotIndex(a) - slotIndex(b))
      .forEach((item) => {
        const index = slotIndex(item);
        hardware.push(
          `<hardware slot="${rack.label} slot ${index}" type="${escapeXml(nameOf(item.type_id))}"/>`,
        );
        if (item.charge) {
          hardware.push(
            `<hardware slot="${rack.label} slot ${index}" type="${escapeXml(nameOf(item.charge.type_id))}"/>`,
          );
        }
      });
  }
  for (const item of fit.items) {
    if (item.slot.type === 'cargo' || item.slot.type === 'drone_bay' || item.slot.type === 'fighter_bay') {
      const slot =
        item.slot.type === 'cargo'
          ? 'cargo'
          : item.slot.type === 'drone_bay'
            ? 'drone bay'
            : 'fighter bay';
      hardware.push(
        `<hardware slot="${slot}" type="${escapeXml(nameOf(item.type_id))}" qty="${item.quantity ?? 1}"/>`,
      );
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<fittings>\n  <fitting name="${escapeXml(name)}">\n    <description value=""/>\n    <shipType value="${escapeXml(nameOf(fit.ship.type_id))}"/>\n${hardware.map((line) => `    ${line}`).join('\n')}\n  </fitting>\n</fittings>\n`;
}

const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);

/** DNA grammar：`fitting:ship:type;qty:type;qty::`；按 低/中/高/改装/子系统/无人机/货柜 排序。 */
export function buildDna(fit: Fit): string {
  const racks: RackKind[] = ['low', 'medium', 'high', 'rig', 'subsystem'];
  const groups: string[] = [];
  for (const kind of racks) {
    const ids = fit.items
      .filter((item) => item.slot.type === kind && 'index' in item.slot)
      .sort((a, b) => slotIndex(a) - slotIndex(b))
      .map((item) => `${item.type_id};1`);
    if (ids.length > 0) {
      groups.push(ids.join(':'));
    }
  }
  const drones = fit.items
    .filter((item) => item.slot.type === 'drone_bay')
    .map((item) => `${item.type_id};${item.quantity ?? 1}`);
  if (drones.length > 0) groups.push(drones.join(':'));
  const cargo = fit.items
    .filter((item) => item.slot.type === 'cargo')
    .map((item) => `${item.type_id};${item.quantity ?? 1}`);
  if (cargo.length > 0) groups.push(cargo.join(':'));
  return `fitting:${fit.ship.type_id}:${groups.join(':')}::`;
}
