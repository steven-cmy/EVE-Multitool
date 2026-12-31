import type { Fit } from '@eveshipfit/dogma-engine';
import { FITTING_LINK, normalizeDna } from '@/modules/fitting/domain/dna';
import { parseEft } from '@/modules/fitting/domain/eft';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { buildDna } from '@/modules/fitting/domain/formats';
import { detectImportFormat, normalizeEft } from '@/modules/fitting/domain/importDetect';
import { useFittingStore, type SavedFit } from '@/modules/fitting/store/FittingStore';
import { loadExportDetails } from './loadExportDetails';

/** 给别的工具做装配链接用。DNA 不带名字、槽位顺序、空槽、突变数值和货柜里的装备 */

export type { SavedFit };

export interface FitForLink {
  dna: string;
  ship: number;
  /** 文字里带的装配名 */
  name?: string;
  /** EFT 里认不出、没有写进去的物品 */
  skipped: string[];
}

const DNA = /^(\d+):(?:\d+_?(?:;\d+)?:)*:$/;

/** 本机保存的装配，最近改的在前 */
export const savedFits = (): SavedFit[] => useFittingStore().sorted;

export async function linkFit(fit: Fit): Promise<Pick<FitForLink, 'dna' | 'ship'>> {
  return { dna: buildDna(fit, await loadExportDetails(fit)), ship: fit.ship.type_id };
}

/** 读粘贴的 EFT、DNA 或游戏里的装配链接；都不是时为空 */
export async function readFitText(input: string): Promise<FitForLink | undefined> {
  const format = detectImportFormat(input);
  if (format === 'dna') {
    const dna = normalizeDna(input).replace(/:*$/, '::');
    const ship = Number(DNA.exec(dna)?.[1]);
    if (!ship) return undefined;
    const plain = input.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const tag = FITTING_LINK.exec(plain);
    const after = tag ? plain.slice(tag.index + tag[0].length) : '';
    const name = /^["']?>([^<]*)</.exec(after)?.[1]?.trim();
    return { dna, ship, name: name || undefined, skipped: [] };
  }
  if (format !== 'eft' || !/^\s*\[[^\]]+,[^\r\n]*\]/.test(input)) return undefined;
  const { fit, skipped } = await getEngineClient().importFit('eft', normalizeEft(input), {});
  return { ...(await linkFit(fit)), name: parseEft(input).fitName || undefined, skipped };
}
