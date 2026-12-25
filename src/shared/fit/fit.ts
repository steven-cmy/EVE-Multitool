import type { FitItem } from '@/core/capabilities/kills/types';

/**
 * 从击杀邮件装配位整理出的装配（纯函数）：按槽位归类、弹药挂到同一 flag 的装备上、同样的合并，
 * 以及导出 EFT 文本和放进链接的编码。
 */

export const FIT_SLOT_KINDS = [
  'high',
  'mid',
  'low',
  'rig',
  'subsystem',
  'service',
  'core',
  'drone',
  'fighter',
] as const;
export type FitSlotKind = (typeof FIT_SLOT_KINDS)[number];

export interface FitLine {
  typeID: number;
  count: number;
  chargeTypeID?: number;
  chargeQuantity?: number;
}

export interface NormalizedFit {
  shipTypeID: number;
  slots: Record<FitSlotKind, FitLine[]>;
  /** 装在槽位上的装备，下标是槽位序号，中间的空槽是 undefined（导出 EFT 用） */
  placed: Partial<Record<FitSlotKind, (FitLine | undefined)[]>>;
}

/** 每种槽位的第一个 flag，和 EFT 里空槽的写法 */
const PLACED_KINDS: Partial<Record<FitSlotKind, { first: number; empty: string }>> = {
  low: { first: 11, empty: 'Low' },
  mid: { first: 19, empty: 'Med' },
  high: { first: 27, empty: 'High' },
  rig: { first: 92, empty: 'Rig' },
  subsystem: { first: 125, empty: 'Subsystem' },
  service: { first: 164, empty: 'Service' },
};

export function slotOfFlag(flag: number): FitSlotKind | undefined {
  if (flag >= 11 && flag <= 18) return 'low';
  if (flag >= 19 && flag <= 26) return 'mid';
  if (flag >= 27 && flag <= 34) return 'high';
  if (flag >= 92 && flag <= 99) return 'rig';
  if (flag >= 125 && flag <= 132) return 'subsystem';
  if (flag >= 164 && flag <= 171) return 'service';
  // 建筑的核心室（QuantumCoreRoom）
  if (flag === 180) return 'core';
  if (flag === 87) return 'drone';
  if (flag >= 158 && flag <= 163) return 'fighter';
  return undefined;
}

export function normalizeFit(
  shipTypeID: number,
  items: FitItem[],
  isCharge: (typeID: number) => boolean,
): NormalizedFit {
  const slots = Object.fromEntries(FIT_SLOT_KINDS.map((kind) => [kind, []])) as unknown as Record<
    FitSlotKind,
    FitLine[]
  >;
  const add = (kind: FitSlotKind, line: FitLine) => {
    const same = slots[kind].find(
      (other) => other.typeID === line.typeID && other.chargeTypeID === line.chargeTypeID,
    );
    if (!same) {
      slots[kind].push({ ...line });
      return;
    }
    same.count += line.count;
    if (line.chargeQuantity) same.chargeQuantity = (same.chargeQuantity ?? 0) + line.chargeQuantity;
  };

  const placed: NormalizedFit['placed'] = {};
  /** 同一个 flag 上多出来的装备，排在这一排最后 */
  const extra: Partial<Record<FitSlotKind, FitLine[]>> = {};
  const place = (kind: FitSlotKind, flag: number, line: FitLine) => {
    const rack = PLACED_KINDS[kind];
    if (!rack) return;
    const single = { ...line, count: 1 };
    const row = (placed[kind] ??= []);
    let left = line.count;
    if (!row[flag - rack.first]) {
      row[flag - rack.first] = single;
      left--;
    }
    for (; left > 0; left--) (extra[kind] ??= []).push(single);
  };

  const flags = new Map<number, FitItem[]>();
  for (const item of items) {
    if (!slotOfFlag(item.flag)) continue;
    flags.set(item.flag, [...(flags.get(item.flag) ?? []), item]);
  }
  for (const [flag, here] of [...flags].sort(([a], [b]) => a - b)) {
    const kind = slotOfFlag(flag)!;
    // 无人机和战斗机按类型合并数量
    if (kind === 'drone' || kind === 'fighter') {
      for (const item of here) add(kind, { typeID: item.typeID, count: item.quantity });
      continue;
    }
    const modules = here.filter((item) => !isCharge(item.typeID));
    const charge = here.find((item) => isCharge(item.typeID));
    modules.forEach((module, index) => {
      const line: FitLine = {
        typeID: module.typeID,
        count: module.quantity,
        ...(charge && index === 0
          ? { chargeTypeID: charge.typeID, chargeQuantity: charge.quantity }
          : {}),
      };
      add(kind, line);
      place(kind, flag, line);
    });
  }
  for (const kind of FIT_SLOT_KINDS) {
    if (placed[kind]) placed[kind] = [...placed[kind], ...(extra[kind] ?? [])];
  }
  return { shipTypeID, slots, placed };
}

/** EFT 的段落顺序：低、中、高、改装件、子系统、服务模块、无人机、战斗机；量子核心写在货柜里，放最后 */
const EFT_ORDER: FitSlotKind[] = [
  'low',
  'mid',
  'high',
  'rig',
  'subsystem',
  'service',
  'drone',
  'fighter',
  'core',
];

/** `nameOf` 要给英文名 */
export function toEft(fit: NormalizedFit, name: string, nameOf: (typeID: number) => string): string {
  const blocks = EFT_ORDER.flatMap((kind) => {
    const rack = PLACED_KINDS[kind];
    // Array.from 会把没有装备的下标也走一遍，写成空槽，重新导入时位置不变
    const lines = rack
      ? Array.from(fit.placed[kind] ?? [], (line) =>
          line
            ? `${nameOf(line.typeID)}${line.chargeTypeID ? `, ${nameOf(line.chargeTypeID)}` : ''}`
            : `[Empty ${rack.empty} slot]`,
        )
      : fit.slots[kind].map((line) => `${nameOf(line.typeID)} x${line.count}`);
    return lines.length ? [lines.join('\n')] : [];
  });
  const title = name.replace(/[\][\r\n]/g, ' ').trim();
  return `[${nameOf(fit.shipTypeID)}, ${title}]\n\n${blocks.join('\n\n')}\n`;
}

/** 装配链接里的 `?eft=`：UTF-8 文本的 base64url */
export function encodeEft(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeEft(encoded: string): string {
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}
