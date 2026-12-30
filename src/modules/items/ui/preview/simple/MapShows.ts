/** 系内地图上按按钮放的特效：放在哪个实体上、放到哪一步 */
import {
  CLOUD_FADE,
  CLOUD_OFF,
  CLOUD_ON,
  CLOUD_STILL,
  cloudShow,
  fireworksShow,
  REACH,
  type ShowKind,
} from '../../../../../../scripts/model-preview/shows.mjs';
import type { DdsImage } from '../dds';
import { loadShow, loadShowTextures } from '../modelApi';
import { Show } from '../Show';
import { forCanvas } from './AliveParts';

/** `on`：正在放；没有时是没放 */
export type ShowState = 'loading' | 'on' | 'failed';

interface Playing {
  kind: ShowKind;
  request: AbortController;
  show?: Show;
  /** 光明之子：按了收起的那一刻 */
  leaving?: number;
}

export class MapShows {
  private readonly playing = new Map<number, Playing>();

  /**
   * @param time 走到第几秒
   * @param check 有显卡不认的贴图就报错
   * @param onState 按钮上写什么变了
   */
  constructor(
    private readonly time: { value: number },
    private readonly check: (images: Iterable<DdsImage>) => void,
    private readonly onState: (id: number, state: ShowState | undefined) => void,
  ) {}

  /** 按一下按钮。烟花放着的时候不管；光明之子再按一下是收起 */
  press(id: number, kind: ShowKind, still: boolean): void {
    const old = this.playing.get(id);
    if (!old) {
      void this.start(id, kind, still);
      return;
    }
    if (!old.show) {
      if (kind === 'cloud') this.stop(id);
      return;
    }
    if (kind !== 'cloud') return;
    if (old.leaving !== undefined) {
      old.leaving = undefined;
      old.show.vary(CLOUD_ON);
      this.onState(id, 'on');
    } else if (still) this.stop(id);
    else {
      old.leaving = this.time.value;
      old.show.vary(CLOUD_OFF);
      this.onState(id, undefined);
    }
  }

  private async start(id: number, kind: ShowKind, still: boolean): Promise<void> {
    const request = new AbortController();
    const { signal } = request;
    const one: Playing = { kind, request };
    this.playing.set(id, one);
    this.onState(id, 'loading');
    try {
      const data = await loadShow(kind === 'cloud' ? cloudShow() : fireworksShow(), signal);
      const images = await loadShowTextures(data, signal);
      signal.throwIfAborted();
      this.check(images.values());
      one.show = new Show(data, images, this.time);
      forCanvas(one.show.group);
      if (kind === 'cloud') one.show.vary(still ? CLOUD_STILL : CLOUD_ON);
      this.onState(id, 'on');
    } catch (error) {
      if (signal.aborted) return;
      console.error('[model preview] cannot play the effect:', error);
      this.playing.delete(id);
      this.onState(id, 'failed');
    }
  }

  /** 这个实体上正在放的 */
  at(id: number | undefined): { show: Show; reach: number } | undefined {
    const one = this.playing.get(id ?? 0);
    return one?.show && { show: one.show, reach: REACH[one.kind] };
  }

  /** 放完了、收起来了的去掉。不在画面里的也要算 */
  sweep(): void {
    for (const [id, { show, leaving, kind }] of this.playing) {
      const gone = leaving !== undefined && this.time.value > leaving + CLOUD_FADE;
      if (gone || (kind === 'fireworks' && show?.over)) this.stop(id);
    }
  }

  /** 只留下这些实体上的 */
  keep(has: (id: number) => boolean): void {
    for (const id of this.playing.keys()) if (!has(id)) this.stop(id);
  }

  private stop(id: number): void {
    const one = this.playing.get(id);
    this.playing.delete(id);
    one?.request.abort();
    one?.show?.dispose();
    if (one && one.leaving === undefined) this.onState(id, undefined);
  }

  dispose(): void {
    this.keep(() => false);
  }
}
