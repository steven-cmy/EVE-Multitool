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
}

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
    modules.forEach((module, index) =>
      add(kind, {
        typeID: module.typeID,
        count: module.quantity,
        ...(charge && index === 0
          ? { chargeTypeID: charge.typeID, chargeQuantity: charge.quantity }
          : {}),
      }),
    );
  }
  return { shipTypeID, slots };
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
    const lines = fit.slots[kind].flatMap((line) => {
      if (kind === 'drone' || kind === 'fighter' || kind === 'core') {
        return [`${nameOf(line.typeID)} x${line.count}`];
      }
      const charge = line.chargeTypeID ? `, ${nameOf(line.chargeTypeID)}` : '';
      return Array<string>(line.count).fill(`${nameOf(line.typeID)}${charge}`);
    });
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
