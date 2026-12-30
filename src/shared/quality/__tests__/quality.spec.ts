import { describe, expect, it } from 'vitest';
import {
  chooseQuality,
  mayLower,
  PRESETS,
  presetOf,
  readQuality,
  slowQuality,
  SlowWatch,
} from '../quality';

describe('画质', () => {
  it('三档各自认得出，差一项就是自定义', () => {
    for (const name of ['low', 'medium', 'high'] as const) {
      expect(presetOf({ ...PRESETS[name] })).toBe(name);
    }
    expect(presetOf({ ...PRESETS.high, motion: false })).toBeUndefined();
  });

  it('没存过、读不出来、不认识的项目用“中”的值', () => {
    const fresh = { items: PRESETS.medium, chosen: false, slow: false };
    for (const text of [null, '', '{', 'null', '3', '{"items":[]}']) {
      expect(readQuality(text, 'medium')).toEqual(fresh);
    }
    const odd = { detail: 'ultra', textures: 'large', lights: 'yes', motion: false, other: 1 };
    expect(readQuality(JSON.stringify({ items: odd, chosen: true }), 'medium')).toEqual({
      items: { ...PRESETS.medium, textures: 'large', motion: false },
      chosen: true,
      slow: false,
    });
    const saved = slowQuality('medium');
    expect(readQuality(JSON.stringify(saved), 'medium')).toEqual(saved);
  });

  it('只有没选过的“中”会自动降档', () => {
    expect(mayLower(readQuality(null, 'medium'), 'medium')).toBe(true);
    expect(mayLower(chooseQuality(PRESETS.medium), 'medium')).toBe(false);
    expect(mayLower(slowQuality('medium'), 'medium')).toBe(false);
    expect(mayLower({ ...readQuality(null, 'medium'), items: PRESETS.high }, 'medium')).toBe(false);
  });
});

describe('一开始是“高”的', () => {
  it('没存过用“高”，画得慢降到“中”，只降一次', () => {
    const fresh = readQuality(null, 'high');
    expect(fresh.items).toEqual(PRESETS.high);
    expect(mayLower(fresh, 'high')).toBe(true);
    const lower = slowQuality('high');
    expect(lower).toEqual({ items: PRESETS.medium, chosen: false, slow: true });
    expect(mayLower(lower, 'high')).toBe(false);
    expect(readQuality(JSON.stringify(lower), 'high')).toEqual(lower);
  });
});

describe('画得慢不慢', () => {
  /** @returns 第几个样本之后该降档 */
  const feed = (watch: SlowWatch, ms: number, count: number) => {
    for (let i = 1; i <= count; i++) if (watch.add(ms)) return i;
    return undefined;
  };

  it('前 30 个不算，连续两组的中位数超过 50 毫秒才降', () => {
    expect(feed(new SlowWatch(), 60, 500)).toBe(150);
    expect(feed(new SlowWatch(), 50, 500)).toBeUndefined();
    expect(feed(new SlowWatch(), 33, 500)).toBeUndefined();
  });

  it('中间有一组不慢就重新数；偶尔几个很慢的不算', () => {
    const watch = new SlowWatch();
    feed(watch, 60, 90);
    feed(watch, 17, 60);
    expect(feed(watch, 60, 119)).toBeUndefined();
    expect(feed(watch, 60, 1)).toBe(1);
    const spikes = new SlowWatch();
    for (let i = 0; i < 600; i++) expect(spikes.add(i % 3 ? 17 : 400)).toBe(false);
  });

  it('换上新的模型后再丢 30 个，拖动时只丢这一组', () => {
    const watch = new SlowWatch();
    feed(watch, 60, 80);
    watch.restart();
    expect(feed(watch, 60, 500)).toBe(150);
    const dragged = new SlowWatch();
    feed(dragged, 60, 80);
    dragged.drop();
    expect(feed(dragged, 60, 500)).toBe(120);
  });
});
