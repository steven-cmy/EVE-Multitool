import { describe, expect, it } from 'vitest';
import { appendMembers, eveWhoRoster } from '../roster';

describe('eveWhoRoster', () => {
  it('整理成和后端一样的形状，读不懂的行丢掉', () => {
    const body = {
      characters: [
        { character_id: 11, name: 'Aafen' },
        { character_id: 'x', name: 'Bad' },
        { character_id: 12 },
      ],
      pagination: { page: 2, total: 501, pages: 2 },
    };
    expect(eveWhoRoster(body, 2, 100)).toEqual({
      members: [{ id: 11, name: 'Aafen' }],
      page: 2,
      pages: 2,
      total: 501,
      fetchedAt: 100,
      source: 'evewho',
      stale: false,
    });
  });

  it('没有名单或页数时报错', () => {
    expect(() => eveWhoRoster({}, 1, 0)).toThrow();
    expect(() => eveWhoRoster({ characters: [] }, 1, 0)).toThrow();
  });
});

describe('appendMembers', () => {
  it('两页重复的角色只留一次', () => {
    const [a, b, c] = [1, 2, 3].map((id) => ({ id, name: `P${id}` }));
    expect(appendMembers([a!, b!], [b!, c!])).toEqual([a, b, c]);
  });
});
