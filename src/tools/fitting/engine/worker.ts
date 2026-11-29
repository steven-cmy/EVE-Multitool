import type { Environment, EsiFitting, Fit as EsfFit } from '@eveshipfit/dogma-engine';
import {
  load_dna,
  load_eft,
  load_esf_link,
  load_esi_fitting,
  post_load,
  save_eft,
  save_esf,
  save_esf_link,
  save_esi_fitting,
} from '@eveshipfit/dogma-engine';
import {
  applyActiveDrones,
  applyActiveFighters,
  applyBoosterSideEffects,
  calculateFit,
  initEngine,
  readStats,
  resetDroneStates,
} from './esf';
import { stripOffline } from '../model';

/** 主线程 → Worker */
export type EngineRequest =
  | { type: 'init'; sdeUrl?: string }
  | {
      type: 'calc';
      id: number;
      fit: EsfFit;
      eft?: string;
      skills?: Record<number, number>;
      environment?: Environment;
      drones?: { typeID: number; count: number }[];
      fighters?: { typeID: number; count: number }[];
      boosterEffects?: { typeID: number; effects: number[] }[];
      validate?: boolean;
    }
  | {
      type: 'import';
      id: number;
      format: 'eft' | 'dna' | 'esi' | 'esf';
      payload: string | EsiFitting;
      skills?: Record<number, number>;
    }
  | { type: 'export-link'; id: number; fit: EsfFit }
  | {
      type: 'export';
      id: number;
      fit: EsfFit;
      format: 'eft' | 'esf' | 'esf-link' | 'esi';
    };

/** Worker → 主线程 */
export type EngineResponse =
  | { type: 'progress'; stage: 'engine' | 'data' | 'init'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'result'; id: number; stats: ReturnType<typeof readStats>; violations: unknown[] }
  | { type: 'imported'; id: number; fit: EsfFit }
  | { type: 'exported-link'; id: number; link: string }
  | { type: 'exported'; id: number; text: string }
  | { type: 'error'; id?: number; message: string };

let ready = false;

/** post_load 会按默认效果重设状态；用主线程传入的槽位状态覆盖回去 */
const slotKey = (item: EsfFit['items'][number]): string =>
  `${item.slot.type}:${'index' in item.slot ? item.slot.index : ''}`;

const restoreStates = (settled: EsfFit, source: EsfFit): EsfFit => {
  const wanted = new Map(source.items.map((item) => [slotKey(item), item.state]));
  return {
    ...settled,
    items: settled.items.map((item) => {
      const state = wanted.get(slotKey(item));
      return state ? { ...item, state } : item;
    }),
  };
};

self.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const data = event.data;

  if (data.type === 'init') {
    if (ready) {
      self.postMessage({ type: 'ready' } satisfies EngineResponse);
      return;
    }
    try {
      await initEngine((stage, loaded, total) => {
        self.postMessage({ type: 'progress', stage, loaded, total } satisfies EngineResponse);
      }, data.sdeUrl);
      ready = true;
      self.postMessage({ type: 'ready' } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
    return;
  }

  if (data.type === 'import') {
    try {
      const loaded =
        data.format === 'dna'
          ? load_dna(data.payload as string)
          : data.format === 'esi'
            ? load_esi_fitting(data.payload as EsiFitting)
            : data.format === 'esf'
              ? load_esf_link(data.payload as string)
              : load_eft(data.payload as string);
      const fit = post_load({
        ...loaded,
        character: { skills: data.skills ?? {} },
      });
      self.postMessage({ type: 'imported', id: data.id, fit } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
    return;
  }

  if (data.type === 'export') {
    try {
      const text =
        data.format === 'eft'
          ? save_eft(data.fit)
          : data.format === 'esf'
            ? save_esf(data.fit)
            : data.format === 'esf-link'
              ? save_esf_link(data.fit)
              : JSON.stringify(save_esi_fitting(data.fit), null, 2);
      self.postMessage({ type: 'exported', id: data.id, text } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
    return;
  }

  if (data.type === 'export-link') {
    try {
      const link = save_esf_link(data.fit);
      self.postMessage({ type: 'exported-link', id: data.id, link } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
    return;
  }

  if (data.type === 'calc') {
    try {
      const skills = data.skills ?? {};
      const environment = data.environment ?? {};
      let fit: EsfFit;

      // 英文 EFT 优先用引擎自己的 load_eft（弹药/突变/状态最完整）
      try {
        if (!data.eft) {
          throw new Error('no eft');
        }
        const loaded = load_eft(data.eft);
        fit = post_load({ ...loaded, character: { skills }, environment });
      } catch {
        fit = post_load({ ...data.fit, character: { skills }, environment });
      }

      fit = restoreStates(fit, data.fit);
      fit = resetDroneStates(fit);

      const drones = (data.drones ?? []).filter((drone) => drone.count > 0);
      if (drones.length > 0) {
        fit = applyActiveDrones(fit, drones.map((drone) => ({ ...drone })));
      }

      const fighters = (data.fighters ?? []).filter((fighter) => fighter.count > 0);
      if (fighters.length > 0) {
        fit = applyActiveFighters(fit, fighters.map((fighter) => ({ ...fighter })));
      }

      if ((data.boosterEffects ?? []).length > 0) {
        fit = applyBoosterSideEffects(fit, data.boosterEffects ?? []);
      }

      const calculation = calculateFit(stripOffline(fit), { validate: data.validate ?? true });
      self.postMessage({
        type: 'result',
        id: data.id,
        stats: readStats(calculation, environment.damage_profile),
        violations: calculation.violations ?? [],
      } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
  }
};
