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
import { initEngine, fetchNames, loadEftLenient, plainMutations } from './esf';
import { computeFit, type ComputeInput, type ComputeResult } from './compute';
import { applyIncoming, restoreStates, type IncomingRequest } from './incoming';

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
      drones?: { typeID: number; count: number; key?: string }[];
      fighters?: { typeID: number; count: number }[];
      boosterEffects?: { typeID: number; effects: number[] }[];
      turrets?: number[];
      singleHit?: number[];
      /** 外部影响：指挥加成等 */
      incoming?: IncomingRequest;
      validate?: boolean;
      /** 正在被毁电，另外给出抵抗电子战和没电以后的数值 */
      threat?: ComputeInput['threat'];
      /** 另外返回伤害图用的数据 */
      combat?: boolean;
      /** 另外找出影响一件装备的技能 */
      impact?: ComputeInput['impact'];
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
  | ({ type: 'result'; id: number } & ComputeResult)
  | { type: 'imported'; id: number; fit: EsfFit; skipped: string[] }
  | { type: 'exported-link'; id: number; link: string }
  | { type: 'exported'; id: number; text: string }
  | { type: 'error'; id?: number; message: string };

let ready = false;

/** names.dat.gz 和 sde.dat.gz 放在一起，初始化时记下地址 */
let namesUrl = `${import.meta.env.BASE_URL}esf/names.dat.gz`;

self.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const data = event.data;

  if (data.type === 'init') {
    if (data.sdeUrl) {
      namesUrl = new URL('names.dat.gz', data.sdeUrl).href;
    }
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
      let skipped: string[] = [];
      const loadEft = async (text: string) => {
        const result = await loadEftLenient(text, () => fetchNames(namesUrl));
        skipped = result.skipped;
        return result.fit;
      };
      const loaded =
        data.format === 'dna'
          ? load_dna(data.payload as string)
          : data.format === 'esi'
            ? load_esi_fitting(data.payload as EsiFitting)
            : data.format === 'esf'
              ? load_esf_link(data.payload as string)
              : await loadEft(data.payload as string);
      const fit = plainMutations(
        post_load({
          ...loaded,
          character: { skills: data.skills ?? {} },
        }),
      );
      self.postMessage({ type: 'imported', id: data.id, fit, skipped } satisfies EngineResponse);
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

      const source = applyIncoming(restoreStates(fit, data.fit), data.incoming);
      const result = computeFit(source, {
        drones: data.drones,
        fighters: data.fighters,
        boosterEffects: data.boosterEffects,
        turrets: data.turrets,
        singleHit: data.singleHit,
        damageProfile: environment.damage_profile,
        validate: data.validate,
        threat: data.threat,
        combat: data.combat,
        impact: data.impact,
      });
      self.postMessage({ type: 'result', id: data.id, ...result } satisfies EngineResponse);
    } catch (error) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
      } satisfies EngineResponse);
    }
  }
};
