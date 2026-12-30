import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { findTypeByExactName, getDogmaAttributes } from '@/core/sde';
import { normalizeDna } from '@/modules/fitting/domain/dna';
import { parseEft } from '@/modules/fitting/domain/eft';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { parseFittingXml, xmlSlots } from '@/modules/fitting/domain/formats';
import {
  detectImportFormat,
  extractEsfLink,
  type ImportFormat,
  normalizeEft,
} from '@/modules/fitting/domain/importDetect';
import { boosterItems, implantItems, podToCargo, settlePod } from '@/modules/fitting/domain/pod';
import { withScenario } from '@/modules/fitting/domain/scenario';
import { decodeScenario, extractScenario } from '@/modules/fitting/domain/scenarioLink';
import { applyGroups, extractGroups } from '@/modules/fitting/domain/weaponGroups';
import { loadPodSlots } from '@/modules/fitting/ui/loadPodSlots';
import { attachEftMutations } from '@/modules/fitting/ui/resolveMutation';

/** 读装配文字：装配窗口的导入和副本地图的装配检查共用 */

export type FitTextFormat = ImportFormat | 'xml';
export interface FitReading {
  skills: Record<number, number>;
  isStructureType: (typeID: number) => boolean;
  t: (key: string, named?: Record<string, unknown>) => string;
}
export interface ReadFit {
  format: FitTextFormat;
  fit: EsfFit;
  name?: string;
  /** 从货柜移到脑插、增效剂槽位的件数 */
  activated: number;
  /** 认不出、已跳过的物品名 */
  skipped?: string[];
  /** 认不出突变的无人机 */
  unresolved?: number;
}

/**
 * 导入前整理脑插 / 增效剂：货柜里的各移一件到空着的对应槽位，多余的和同槽位冲突的留在货柜。
 * 分享链接本身写明了哪些激活、哪些在货柜，保持原样（`activateCargo` 传 false）。
 */
export async function settleImported(
  imported: EsfFit,
  isStructureType: FitReading['isStructureType'],
  activateCargo = true,
) {
  if (isStructureType(imported.ship.type_id)) {
    return { settled: podToCargo(imported), activated: 0 };
  }
  const count = (target: EsfFit) => implantItems(target).length + boosterItems(target).length;
  const settled = settlePod(imported, await loadPodSlots(imported), activateCargo);
  return {
    settled,
    activated: activateCargo ? Math.max(0, count(settled) - count(imported)) : 0,
  };
}

/** 分享链接里的附加条件（指挥加成等）加到装配上；没有这个参数时原样返回 */
export const attachScenario = async (
  imported: EsfFit,
  encoded: string | undefined | null,
  skills: FitReading['skills'],
) =>
  encoded
    ? withScenario(
        imported,
        await decodeScenario(encoded, async (esf) => {
          const { fit: own } = await getEngineClient().importFit('esf', esf, skills);
          return own;
        }),
      )
    : imported;

async function buildXmlFit(text: string, t: FitReading['t']): Promise<EsfFit> {
  const parsed = parseFittingXml(text)[0];
  if (!parsed) {
    throw new Error(t('fitting.errors.xmlEmpty'));
  }
  const shipID = await findTypeByExactName(parsed.ship);
  if (!shipID) {
    throw new Error(t('fitting.errors.unknownShip', { name: parsed.ship }));
  }
  const entries = xmlSlots(parsed).items;
  const attributeIDs = entries.some((entry) => entry.mutation)
    ? new Map([...(await getDogmaAttributes())].map(([id, row]) => [row.name, id]))
    : new Map<string, number>();
  const items: EsfFit['items'] = [];
  for (const entry of entries) {
    const typeID = await findTypeByExactName(entry.typeName);
    if (!typeID) {
      continue;
    }
    const slot = entry.kind
      ? { type: entry.kind, index: entry.index ?? 0 }
      : entry.special === 'drone'
        ? { type: 'drone_bay' as const }
        : entry.special === 'fighter'
          ? { type: 'fighter_bay' as const }
          : { type: 'cargo' as const };
    // 原版装备或某个属性认不出时不带突变，按没有属性值的深渊装备处理（标为无效，不会算错）
    const base = entry.mutation && (await findTypeByExactName(entry.mutation.base));
    const mutaplasmid =
      entry.mutation?.mutaplasmid && (await findTypeByExactName(entry.mutation.mutaplasmid));
    const rolls = entry.mutation?.attributes.map(
      ({ name, value }) => [attributeIDs.get(name), value] as const,
    );
    items.push({
      type_id: typeID,
      slot,
      state: 'active',
      quantity: entry.quantity,
      ...(base && rolls?.every(([id]) => id !== undefined)
        ? {
            mutation: {
              base,
              attributes: Object.fromEntries(rolls),
              ...(mutaplasmid ? { mutaplasmid } : {}),
            },
          }
        : {}),
    } as EsfFit['items'][number]);
  }
  return { ship: { type_id: shipID }, name: parsed.name, items } as EsfFit;
}

const detect = (text: string): FitTextFormat =>
  /^\s*(<\?xml|<fittings)/i.test(text) ? 'xml' : detectImportFormat(text);

/** 读一整套装配；认不出时抛出写给用户看的原因 */
export async function readFitText(
  text: string,
  { skills, isStructureType, t }: FitReading,
  format: FitTextFormat = detect(text),
): Promise<ReadFit> {
  if (format === 'xml') {
    const imported = await buildXmlFit(text, t);
    const { settled, activated } = await settleImported(imported, isStructureType);
    return { format, fit: settled, name: imported.name, activated };
  }

  let payload: string | object = text;
  if (format === 'esf') {
    const link = extractEsfLink(text);
    if (!link) {
      throw new Error(t('fitting.window.importBadLink'));
    }
    payload = link;
  } else if (format === 'dna') {
    payload = normalizeDna(text);
  } else if (format === 'esi') {
    payload = JSON.parse(text) as object;
  } else {
    payload = normalizeEft(text);
  }

  const parsed = format === 'eft' ? parseEft(text) : undefined;
  const { fit: loaded, skipped } = await getEngineClient().importFit(
    format,
    payload as string,
    skills,
  );
  const { fit: imported, unresolved } = parsed
    ? await attachEftMutations(loaded, parsed)
    : {
        fit:
          format === 'esf'
            ? applyGroups(
                await attachScenario(loaded, extractScenario(text), skills),
                extractGroups(text) ?? '',
              )
            : loaded,
        unresolved: 0,
      };
  const name =
    parsed?.fitName ??
    ('name' in imported && typeof imported.name === 'string' ? imported.name : undefined);
  const { settled, activated } = await settleImported(imported, isStructureType, format !== 'esf');
  return { format, fit: settled, name, activated, skipped, unresolved };
}
