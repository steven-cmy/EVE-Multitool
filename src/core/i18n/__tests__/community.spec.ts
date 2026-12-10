import { describe, expect, it } from 'vitest';
import { resolveLocalized } from '../community';

describe('resolveLocalized', () => {
  it('官方字段优先', () => {
    expect(
      resolveLocalized({
        official: 'Official',
        communityKey: 'term:hac',
        own: 'Own',
        language: 'zh',
      }),
    ).toBe('Official');
  });

  it('无官方字段时社区俗称优先于自译', () => {
    expect(resolveLocalized({ communityKey: 'term:hac', own: 'Own', language: 'zh' })).toBe(
      '重型突击巡洋舰',
    );
  });

  it('最后回退英文/自有翻译', () => {
    expect(resolveLocalized({ own: 'Own', language: 'de' })).toBe('Own');
    expect(resolveLocalized({ language: 'de' })).toBe('');
  });
});
