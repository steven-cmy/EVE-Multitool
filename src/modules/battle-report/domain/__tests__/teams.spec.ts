import { describe, expect, it } from 'vitest';
import { compareTeams, leadingParty } from '../teams';
import { OTHER_COLOR, SIDE_COLORS, sideColor } from '../colors';

const order = (teams: [string, number][]) =>
  teams
    .map(([id, pilots]) => ({ id, pilots }))
    .sort(compareTeams)
    .map((team) => team.id);

describe('团队排序', () => {
  it('人数从多到少', () => {
    expect(
      order([
        ['side-1', 2],
        ['side-2', 9],
        ['side-3', 5],
      ]),
    ).toEqual(['side-2', 'side-3', 'side-1']);
  });

  it('人数一样时按编号的数值，不按字符串', () => {
    expect(
      order([
        ['side-10', 3],
        ['side-2', 3],
      ]),
    ).toEqual(['side-2', 'side-10']);
  });

  it('「其他」人再多也排最后', () => {
    expect(
      order([
        ['other', 99],
        ['side-1', 1],
      ]),
    ).toEqual(['side-1', 'other']);
  });
});

describe('团队用谁命名', () => {
  const names: Record<string, string> = { 'a:1': 'Zulu', 'a:2': 'Alpha', npc: 'NPC' };
  const nameOf = (key: string) => names[key] ?? key;

  it('人数最多的一方', () => {
    const pilots = new Map([
      ['a:1', 5],
      ['a:2', 2],
    ]);
    expect(leadingParty(['a:2', 'a:1'], pilots, nameOf)).toBe('a:1');
  });

  it('人数一样时取名字靠前的', () => {
    const pilots = new Map([
      ['a:1', 3],
      ['a:2', 3],
    ]);
    expect(leadingParty(['a:1', 'a:2'], pilots, nameOf)).toBe('a:2');
  });

  it('人数一样时伤害高的优先，不看名字', () => {
    const pilots = new Map([
      ['a:1', 3],
      ['a:2', 3],
    ]);
    const damage = new Map([
      ['a:1', 900],
      ['a:2', 100],
    ]);
    // 名字靠前的是 Alpha（a:2），但 Zulu（a:1）伤害更高
    expect(leadingParty(['a:2', 'a:1'], pilots, nameOf, damage)).toBe('a:1');
  });

  it('人数和伤害都一样才取名字靠前的', () => {
    const pilots = new Map([
      ['a:1', 3],
      ['a:2', 3],
    ]);
    const damage = new Map([
      ['a:1', 500],
      ['a:2', 500],
    ]);
    expect(leadingParty(['a:1', 'a:2'], pilots, nameOf, damage)).toBe('a:2');
  });

  it('人数多的伤害再低也先', () => {
    const pilots = new Map([
      ['a:1', 5],
      ['a:2', 2],
    ]);
    const damage = new Map([
      ['a:1', 10],
      ['a:2', 9999],
    ]);
    expect(leadingParty(['a:2', 'a:1'], pilots, nameOf, damage)).toBe('a:1');
  });

  it('NPC 只有整边只剩它时才算', () => {
    expect(leadingParty(['npc', 'a:1'], new Map([['npc', 50]]), nameOf)).toBe('a:1');
    expect(leadingParty(['npc'], new Map(), nameOf)).toBe('npc');
  });
});

describe('团队颜色', () => {
  it('跟着编号走，第 6 个回到第一种，「其他」是灰色', () => {
    expect(sideColor('side-1')).toBe(SIDE_COLORS[0]);
    expect(sideColor('side-3')).toBe(SIDE_COLORS[2]);
    expect(sideColor('side-6')).toBe(SIDE_COLORS[0]);
    expect(sideColor('other')).toBe(OTHER_COLOR);
  });
});
