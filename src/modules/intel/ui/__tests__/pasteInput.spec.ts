import { describe, expect, it } from 'vitest';
import { parsePasteInput } from '../../domain/pasteInput';

describe('parsePasteInput', () => {
  it('认 zKill 链接、单行名字和 ID，拒绝其它内容', () => {
    expect(parsePasteInput('https://zkillboard.com/corporation/98000001/')).toEqual({
      entity: { kind: 'corporation', id: 98000001 },
    });
    expect(parsePasteInput(' Some Pilot \n')).toEqual({ query: 'Some Pilot' });
    expect(parsePasteInput('12345')).toEqual({ query: '12345' });
    expect(parsePasteInput('a\nb')).toBeUndefined();
    expect(parsePasteInput('https://example.com/')).toBeUndefined();
  });
});
