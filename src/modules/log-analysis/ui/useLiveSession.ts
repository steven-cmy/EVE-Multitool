import { inject, onBeforeUnmount, ref, shallowRef } from 'vue';
import { routerKey } from 'vue-router';
import { backendBase } from '@/core/backend';
import { LiveSession } from '../domain/live';
import { RelayUplink, roomSocketUrl, type LinkStatus } from '../domain/relayClient';
import { HelperTailer, helperUrl, loadPairing, parsePairing, savePairing, forgetPairing, type HelperPairing } from '../domain/helperSource';
import { LogTailer, type TailFile } from '../domain/tail';
import { loadDirHandle, saveDirHandle } from './dirStore';
import { focusRate } from '../domain/targets';
import type { ControlInterval } from '../domain/control';
import type { SecondBin } from '../domain/bins';

/** 只用到的 File System Access 接口（TypeScript 的 DOM 库里没有）。 */
interface DirHandle {
  name: string;
  requestPermission?(desc: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>;
  values(): AsyncIterable<{ kind: string; name: string; getFile(): Promise<File> }>;
}
type Picker = (opts?: { mode?: 'read'; id?: string; startIn?: string }) => Promise<DirHandle>;

export const liveSupported = (): boolean => typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker === 'function';

const NAME_RE = /^(\d{4})(\d{2})(\d{2})_\d{6}(?:_\d+)?\.txt$/;
/** 文件名里的会话日期早于这么多天就不看（目录里可能有上千个旧文件）。 */
const MAX_AGE_DAYS = 3;

export interface LiveRow {
  char: string;
  name: string;
  dps: { 10: number; 30: number; 60: number };
  hps30: number;
  taken10: number;
  dmgOut: number;
  repOut: number;
  /** 最近 30 秒的电容速率（GJ/s）。 */
  cap: Record<'neutOut' | 'nosOut' | 'neutIn' | 'nosIn' | 'capOut' | 'capIn', number>;
}
export interface LiveSnapshot {
  rows: LiveRow[];
  targets: { key: string; damage: number; share: number }[];
  focus: number;
  control: ControlInterval[];
  /** 各角色最近一小时的每秒桶（曲线、每目标统计与毁空判定的输入）。 */
  bins: SecondBin[];
  names: Record<string, string>;
  at: number;
}

/** 目录 → `TailFile` 列表：只对近几天的会话文件调用 getFile。 */
export function dirLister(dir: DirHandle, now: () => number = Date.now): () => Promise<TailFile[]> {
  return async () => {
    const out: TailFile[] = [];
    const minDay = now() - MAX_AGE_DAYS * 86400_000;
    for await (const entry of dir.values()) {
      const m = entry.kind === 'file' ? NAME_RE.exec(entry.name) : null;
      if (!m || Date.UTC(+m[1], +m[2] - 1, +m[3]) + 86400_000 < minDay) continue;
      const file = await entry.getFile();
      out.push({
        name: entry.name,
        size: file.size,
        lastModified: file.lastModified,
        read: async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()),
      });
    }
    return out;
  };
}

export function snapshotOf(session: LiveSession, now: number): LiveSnapshot {
  const rows: LiveRow[] = [];
  const total = new Map<string, number>();
  const control: ControlInterval[] = [];
  const bins: SecondBin[] = [];
  for (const c of session.chars.values()) {
    const m = c.metrics;
    rows.push({ char: c.char, name: c.name ?? c.char, dps: { 10: m.dps(10), 30: m.dps(30), 60: m.dps(60) }, hps30: m.hps(30), taken10: m.takenDps(10), dmgOut: m.totals.dmgOut, repOut: m.totals.repOut, cap: { neutOut: m.rateOf('neutOut', 30), nosOut: m.rateOf('nosOut', 30), neutIn: m.rateOf('neutIn', 30), nosIn: m.rateOf('nosIn', 30), capOut: m.rateOf('capOut', 30), capIn: m.rateOf('capIn', 30) } });
    bins.push(...m.history);
    for (const [k, v] of m.byTarget) total.set(k, (total.get(k) ?? 0) + v);
    control.push(...m.intervals());
  }
  const all = [...total].map(([key, damage]) => ({ key, damage })).sort((a, b) => b.damage - a.damage);
  const sum = all.reduce((a, b) => a + b.damage, 0);
  const stats = all.map((t) => ({ key: t.key, damage: t.damage, byPlayer: new Map<string, number>(), hits: 0, first: 0, last: 0, deflected: 0 }));
  return {
    rows: rows.sort((a, b) => b.dps[30] - a.dps[30]),
    targets: all.slice(0, 8).map((t) => ({ ...t, share: sum ? t.damage / sum : 0 })),
    focus: focusRate(stats).rate,
    control: control.sort((a, b) => b.end - a.end).slice(0, 12),
    bins,
    names: Object.fromEntries(rows.map((r) => [r.char, r.name])),
    at: now,
  };
}

export function useLiveSession() {
  const running = ref(false);
  const error = ref<string | undefined>();
  const folder = ref('');
  const snapshot = shallowRef<LiveSnapshot | undefined>();
  let session: LiveSession | undefined;
  let uplink: RelayUplink | undefined;
  const shareCode = ref('');
  const shareStatus = ref<LinkStatus | undefined>();
  const shareBacklog = ref(0);
  const shareError = ref<string | undefined>();
  const hideTargets = ref(false);
  const router = inject(routerKey, null);
  const source = ref<'folder' | 'helper' | undefined>();
  /** 上次选过的文件夹（只记名字，句柄在 IndexedDB 里）。 */
  const lastFolder = ref('');
  let lastHandle: DirHandle | undefined;
  const pairing = ref<HelperPairing | undefined>();
  const helperStatus = ref<LinkStatus | undefined>();
  const helperVersion = ref('');
  const helperGaps = ref(0);
  let helper: HelperTailer | undefined;
  let worker: Worker | undefined;
  let fallback: ReturnType<typeof setInterval> | undefined;
  let busy = false;

  const tick = async () => {
    if (!session || busy) return;
    busy = true;
    try {
      await session.step(Date.now());
      if (uplink) {
        uplink.setChars(new Map([...session.chars].map(([k, c]) => [k, c.name])));
        uplink.tick();
        shareBacklog.value = uplink.backlog;
        shareError.value = uplink.error;
      }
      if (helper) {
        helperVersion.value = helper.version;
        helperGaps.value = helper.gaps;
      }
      snapshot.value = snapshotOf(session, Date.now());
      error.value = undefined;
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  };

  async function start(): Promise<void> {
    const picker = (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
    if (!picker) return;
    let dir: DirHandle;
    try {
      // id 让浏览器记住上次打开的位置，startIn 让第一次直接从“文档”开始（游戏日志在 文档/EVE/logs/Gamelogs）
      dir = await picker({ mode: 'read', id: 'eve-gamelogs', startIn: 'documents' });
    } catch {
      return; // 用户取消
    }
    void saveDirHandle(dir);
    lastHandle = dir;
    lastFolder.value = dir.name;
    folder.value = dir.name;
    source.value = 'folder';
    run(new LogTailer(dirLister(dir)));
  }

  /** 继续上次的文件夹：必须在点击里调用，浏览器会再确认一次读取权限。 */
  async function resume(): Promise<void> {
    if (!lastHandle) return;
    const granted = await lastHandle.requestPermission?.({ mode: 'read' }).catch(() => 'denied');
    if (granted !== 'granted') return;
    folder.value = lastHandle.name;
    source.value = 'folder';
    run(new LogTailer(dirLister(lastHandle)));
  }

  function run(tailer: import('../domain/tail').EventSource): void {
    session = new LiveSession(tailer, { onBins: (bins) => uplink?.push(bins) });
    running.value = true;
    if (typeof Worker !== 'undefined') {
      worker = new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = () => void tick();
      worker.postMessage('start');
    } else fallback = setInterval(() => void tick(), 1000);
    void tick();
  }

  /** 读取地址里的配对信息（或上次保存的），把它存起来并从地址栏里去掉。 */
  function loadHelperPairing(): void {
    const fresh = typeof location !== 'undefined' ? parsePairing(location.hash) : undefined;
    if (fresh) {
      savePairing(fresh);
      if (router) void router.replace({ query: router.currentRoute.value.query, hash: '' });
      else history.replaceState(null, '', location.pathname + location.search);
    }
    pairing.value = fresh ?? loadPairing();
  }

  /** 用本机小程序作为日志来源。 */
  function startHelper(): void {
    if (!pairing.value) return;
    folder.value = '';
    source.value = 'helper';
    helper = new HelperTailer(helperUrl(pairing.value), (url) => new WebSocket(url) as unknown as import('../domain/relayClient').WsLike, (st) => (helperStatus.value = st));
    run(helper);
  }

  /** 采集页由小程序直接告知配对信息，不存、不读地址栏。 */
  function setPairing(p: HelperPairing): void {
    pairing.value = p;
  }

  function unpair(): void {
    forgetPairing();
    pairing.value = undefined;
  }

  /** 把本机的每秒数据上传到房间（只传每秒汇总；可选不带目标名）。 */
  function share(code: string): void {
    stopShare();
    shareCode.value = code.toUpperCase();
    shareError.value = undefined;
    uplink = new RelayUplink(roomSocketUrl(backendBase(), shareCode.value), {
      factory: (url) => new WebSocket(url) as unknown as import('../domain/relayClient').WsLike,
      hideTargets: () => hideTargets.value,
      onStatus: (st) => (shareStatus.value = st),
    });
  }

  function stopShare(): void {
    uplink?.stop();
    uplink = undefined;
    shareStatus.value = undefined;
    shareCode.value = '';
    shareBacklog.value = 0;
  }

  function stop(): void {
    stopShare();
    helper?.stop();
    helper = undefined;
    helperStatus.value = undefined;
    source.value = undefined;
    worker?.postMessage('stop');
    worker?.terminate();
    worker = undefined;
    if (fallback) clearInterval(fallback);
    fallback = undefined;
    session = undefined;
    running.value = false;
  }

  loadHelperPairing();
  void loadDirHandle<DirHandle>().then((h) => {
    if (h && typeof h.name === 'string') {
      lastHandle = h;
      lastFolder.value = h.name;
    }
  });
  onBeforeUnmount(stop);
  return { source, lastFolder, resume, pairing, helperStatus, helperVersion, helperGaps, startHelper, unpair, setPairing, running, error, folder, snapshot, start, stop, supported: liveSupported(), share, stopShare, shareCode, shareStatus, shareBacklog, shareError, hideTargets };
}
