import type { ZkbInfo } from './types';

interface Patchable {
  killmailID: number;
  victim: unknown;
  zkb?: ZkbInfo;
  iskValue?: number;
  valueSource?: string;
}

/**
 * 把补到的 zkb 就地写进页面上已有的击杀对象：同一封击杀在结果、遭遇、战斗里可能是
 * 不同的副本，所以整棵对象树走一遍。传进来的要是响应式对象，改动才会反映到界面上。
 */
export function patchZkb(roots: unknown[], found: ReadonlyMap<number, ZkbInfo>): void {
  if (found.size === 0) return;
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if ('killmailID' in value && 'victim' in value) {
      const kill = value as Patchable;
      const zkb = found.get(kill.killmailID);
      if (!zkb || kill.zkb) return;
      kill.zkb = zkb;
      if (kill.iskValue !== undefined) {
        kill.iskValue = zkb.totalValue;
        kill.valueSource = 'zkb';
      }
      return;
    }
    if (value instanceof Map || value instanceof Set) value.forEach(visit);
    else Object.values(value).forEach(visit);
  };
  roots.forEach(visit);
}
