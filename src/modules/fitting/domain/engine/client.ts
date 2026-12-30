import type { Environment, Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { EngineRequest, EngineResponse } from './worker';
import type { ComputeInput, ComputeResult } from './compute';
import type { IncomingRequest } from './incoming';

export type EngineStage = 'engine' | 'data' | 'init';
export type EngineProgress = (stage: EngineStage) => void;

export interface CalcRequest {
  fit: EsfFit;
  eft?: string;
  skills?: Record<number, number>;
  environment?: Environment;
  drones?: { typeID: number; count: number; key?: string }[];
  fighters?: { typeID: number; count: number }[];
  boosterEffects?: { typeID: number; effects: number[] }[];
  /** 炮台硬点模块的 typeID */
  turrets?: number[];
  /** 收割者类末日武器的 typeID */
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

export type CalcResult = ComputeResult;

export interface ImportResult {
  fit: EsfFit;
  /** EFT 里认不出、已跳过的物品名 */
  skipped: string[];
}

/**
 * 引擎 Worker 客户端：主线程只负责发 Fit、收统计，WASM 计算在 Worker 里跑。
 * 计算请求按 id 配对，超时（5s）会 reject。
 */

const CALC_TIMEOUT_MS = 5000;

class EngineClient {
  private worker: Worker | undefined;
  private readyPromise: Promise<void> | undefined;
  private onProgress: ((stage: EngineStage) => void) | undefined;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (result: CalcResult) => void; reject: (error: Error) => void; timer: number }
  >();
  private importPending = new Map<
    number,
    { resolve: (result: ImportResult) => void; reject: (error: Error) => void; timer: number }
  >();
  private exportPending = new Map<
    number,
    { resolve: (link: string) => void; reject: (error: Error) => void; timer: number }
  >();

  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<EngineResponse>) => {
      const data = event.data;
      if (data.type === 'progress') {
        this.onProgress?.(data.stage);
        return;
      }
      if (data.type === 'ready') {
        this.readyResolve?.();
        return;
      }
      if (data.type === 'error') {
        if (data.id === undefined) {
          this.readyReject?.(new Error(data.message));
        } else {
          const entry = this.pending.get(data.id);
          if (entry) {
            window.clearTimeout(entry.timer);
            this.pending.delete(data.id);
            entry.reject(new Error(data.message));
          }
          const importEntry = this.importPending.get(data.id);
          if (importEntry) {
            window.clearTimeout(importEntry.timer);
            this.importPending.delete(data.id);
            importEntry.reject(new Error(data.message));
          }
          const exportEntry = this.exportPending.get(data.id);
          if (exportEntry) {
            window.clearTimeout(exportEntry.timer);
            this.exportPending.delete(data.id);
            exportEntry.reject(new Error(data.message));
          }
        }
        return;
      }
      if (data.type === 'imported') {
        const entry = this.importPending.get(data.id);
        if (entry) {
          window.clearTimeout(entry.timer);
          this.importPending.delete(data.id);
          entry.resolve({ fit: data.fit, skipped: data.skipped });
        }
        return;
      }
      if (data.type === 'exported') {
        const entry = this.exportPending.get(data.id);
        if (entry) {
          window.clearTimeout(entry.timer);
          this.exportPending.delete(data.id);
          entry.resolve(data.text);
        }
        return;
      }
      if (data.type === 'exported-link') {
        const entry = this.exportPending.get(data.id);
        if (entry) {
          window.clearTimeout(entry.timer);
          this.exportPending.delete(data.id);
          entry.resolve(data.link);
        }
        return;
      }
      if (data.type === 'result') {
        const entry = this.pending.get(data.id);
        if (entry) {
          window.clearTimeout(entry.timer);
          this.pending.delete(data.id);
          entry.resolve({
            stats: data.stats,
            violations: data.violations,
            limits: data.limits,
            combat: data.combat,
            threat: data.threat,
            skills: data.skills,
          });
        }
      }
    };
    worker.onerror = (event) => {
      this.readyReject?.(new Error(event.message || 'engine worker failed'));
    };
    this.worker = worker;
    return worker;
  }

  private readyResolve: (() => void) | undefined;
  private readyReject: ((error: Error) => void) | undefined;

  init(onProgress?: (stage: EngineStage) => void): Promise<void> {
    this.onProgress = onProgress;
    if (!this.readyPromise) {
      this.readyPromise = new Promise<void>((resolve, reject) => {
        this.readyResolve = resolve;
        this.readyReject = reject;
        // 由主线程算绝对地址：Worker 在 /assets/ 下，不能用相对路径
        const base = new URL(import.meta.env.BASE_URL, window.location.origin);
        const sdeUrl = new URL('esf/sde.dat.gz', base).href;
        this.ensureWorker().postMessage({ type: 'init', sdeUrl } satisfies EngineRequest);
      }).catch((error) => {
        this.readyPromise = undefined;
        throw error;
      });
    }
    return this.readyPromise;
  }

  /**
   * 引擎就绪后才能发请求：Worker 里 wasm 未初始化时调用任何引擎函数都会抛
   * `__wbindgen_malloc` 的 undefined 错误。init 已在进行时复用同一个 Promise（不覆盖进度回调）。
   */
  private ready(): Promise<void> {
    return this.readyPromise ?? this.init();
  }

  async calculate(request: CalcRequest): Promise<CalcResult> {
    await this.ready();
    return new Promise<CalcResult>((resolve, reject) => {
      const id = this.nextId++;
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('engine calculation timed out'));
      }, CALC_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer });
      // Vue reactive 代理不能 structured-clone，统一转纯数据
      const payload = JSON.parse(
        JSON.stringify({ type: 'calc', id, ...request }),
      ) as EngineRequest;
      this.ensureWorker().postMessage(payload);
    });
  }

  async importFit(
    format: 'eft' | 'dna' | 'esi' | 'esf',
    payload: string | import('@eveshipfit/dogma-engine').EsiFitting,
    skills: Record<number, number>,
  ): Promise<ImportResult> {
    await this.ready();
    return new Promise<ImportResult>((resolve, reject) => {
      const id = this.nextId++;
      const timer = window.setTimeout(() => {
        this.importPending.delete(id);
        reject(new Error('engine import timed out'));
        // 非英文 EFT 第一次导入要先下载各语言物品名
      }, format === 'eft' ? 60000 : 10000);
      this.importPending.set(id, { resolve, reject, timer });
      this.ensureWorker().postMessage({
        type: 'import',
        id,
        format,
        payload,
        skills,
      } satisfies EngineRequest);
    });
  }

  /** 生成 esf/1 分享链接（二进制 base64url，和 eveship.fit 的 ?fit= 兼容） */
  async exportLink(fit: EsfFit): Promise<string> {
    await this.ready();
    return new Promise<string>((resolve, reject) => {
      const id = this.nextId++;
      const timer = window.setTimeout(() => {
        this.exportPending.delete(id);
        reject(new Error('engine export timed out'));
      }, 5000);
      this.exportPending.set(id, { resolve, reject, timer });
      const payload = JSON.parse(JSON.stringify({ type: 'export-link', id, fit })) as EngineRequest;
      this.ensureWorker().postMessage(payload);
    });
  }

  async exportFit(
    fit: EsfFit,
    format: 'eft' | 'esf' | 'esf-link' | 'esi',
  ): Promise<string> {
    await this.ready();
    return new Promise<string>((resolve, reject) => {
      const id = this.nextId++;
      const timer = window.setTimeout(() => {
        this.exportPending.delete(id);
        reject(new Error('engine export timed out'));
      }, 5000);
      this.exportPending.set(id, { resolve, reject, timer });
      const payload = JSON.parse(
        JSON.stringify({ type: 'export', id, fit, format }),
      ) as EngineRequest;
      this.ensureWorker().postMessage(payload);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.readyPromise = undefined;
  }
}

let client: EngineClient | undefined;

export const getEngineClient = (): EngineClient => {
  client ??= new EngineClient();
  return client;
};
