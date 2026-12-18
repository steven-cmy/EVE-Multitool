import { describe, expect, it } from 'vitest';
import type { SideDamage } from '../../domain/pilots';
import { teamNames } from '../useTeamName';

const i18n = {
  t: (key: string, values: { name?: string; team?: string; letter?: string }) =>
    key === 'br.detail.teamLettered' ? `${values.team} ${values.letter}` : `Team ${values.name}`,
} as never;
const names: Record<string, string> = {
  'a:1': 'Goonswarm Federation',
  'a:2': 'Empyrean Edict',
  'a:3': 'Curatores',
  'c:7': 'Red Sky Morning',
  'c:8': 'Silver Wing',
  'c:9': 'Deep Cats',
  'f:500001': 'Caldari State',
  'f:500003': 'Amarr Empire',
};
const partyName = (key: string) => names[key] ?? key.slice(2);

/** 一个团队里各联盟/军团的人数，以及飞行员所在的军团 */
const data = (
  teams: Record<string, { groups: [string, number][]; corps?: number[] }>,
): Map<string, SideDamage> =>
  new Map(
    Object.entries(teams).map(([sideId, team]) => [
      sideId,
      {
        sideId,
        groups: team.groups.map(([party, pilots]) => ({ party, pilots })),
        pilots: (team.corps ?? []).map((corporationID) => ({ corporationID })),
      } as unknown as SideDamage,
    ]),
  );

const named = (
  sides: { id: string; parties: string[]; factionID?: number }[],
  teams: Parameters<typeof data>[0] = {},
) => [...teamNames(sides, data(teams), partyName, i18n).values()];

describe('团队名', () => {
  it('有共同势力时用势力名', () => {
    expect(named([{ id: 'side-1', parties: ['a:1'], factionID: 500001 }])).toEqual([
      'Team Caldari State',
    ]);
  });

  it('否则用人数最多的联盟/军团；名字还没取到时先用 ID', () => {
    const sides = [
      { id: 'side-1', parties: ['a:4', 'a:5'] },
      { id: 'side-2', parties: ['a:1'] },
    ];
    expect(
      named(sides, {
        'side-1': {
          groups: [
            ['a:4', 1],
            ['a:5', 4],
          ],
        },
      }),
    ).toEqual(['Team 5', 'Team Goonswarm Federation']);
  });

  it('重名的团队改用人数最多的联盟，不重名的不动；联盟优先于人数更多的军团', () => {
    const sides = [
      { id: 'side-1', parties: ['a:2', 'a:3'], factionID: 500003 },
      { id: 'side-2', parties: ['a:1', 'c:7'], factionID: 500003 },
      { id: 'side-3', parties: ['a:4'], factionID: 500001 },
    ];
    const teams = {
      'side-1': {
        groups: [
          ['a:2', 13],
          ['a:3', 6],
        ] as [string, number][],
      },
      'side-2': {
        groups: [
          ['a:1', 1],
          ['c:7', 9],
        ] as [string, number][],
      },
    };
    expect(named(sides, teams)).toEqual([
      'Team Empyrean Edict',
      'Team Goonswarm Federation',
      'Team Caldari State',
    ]);
  });

  it('没有联盟时用人数最多的军团', () => {
    const sides = [
      { id: 'side-1', parties: ['a:2'], factionID: 500003 },
      { id: 'side-2', parties: ['c:7', 'c:8'], factionID: 500003 },
    ];
    const teams = {
      'side-2': {
        groups: [
          ['c:7', 2],
          ['c:8', 5],
        ] as [string, number][],
      },
    };
    expect(named(sides, teams)).toEqual(['Team Empyrean Edict', 'Team Silver Wing']);
  });

  it('改名后仍重名，加上人数最多的军团', () => {
    names['a:6'] = 'Twin';
    names['a:7'] = 'Twin';
    const sides = [
      { id: 'side-1', parties: ['a:6'] },
      { id: 'side-2', parties: ['a:7'] },
    ];
    const teams = {
      'side-1': { groups: [['a:6', 3]] as [string, number][], corps: [8, 9, 9] },
      'side-2': { groups: [['a:7', 1]] as [string, number][], corps: [7] },
    };
    expect(named(sides, teams)).toEqual(['Team Twin · Deep Cats', 'Team Twin · Red Sky Morning']);
  });

  it('加公司名后仍重名，按团队大小依次加 A、B', () => {
    names['a:8'] = 'Mirror';
    names['a:9'] = 'Mirror';
    const sides = [
      { id: 'side-1', parties: ['a:8'] },
      { id: 'side-2', parties: ['a:9'] },
      { id: 'side-3', parties: ['a:1'] },
    ];
    const teams = {
      'side-1': { groups: [['a:8', 1]] as [string, number][], corps: [9] },
      'side-2': { groups: [['a:9', 3]] as [string, number][], corps: [9, 9, 9] },
    };
    expect(named(sides, teams)).toEqual([
      'Team Mirror · Deep Cats B',
      'Team Mirror · Deep Cats A',
      'Team Goonswarm Federation',
    ]);
  });
});
