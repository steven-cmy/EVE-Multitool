import { describe, expect, it } from 'vitest';
import { teamName } from '../useTeamName';

const i18n = { t: (_key: string, values: { name: string }) => `Team ${values.name}` } as never;
const names: Record<string, string> = {
  'a:1': 'Goonswarm Federation',
  'f:500001': 'Caldari State',
};
const partyName = (key: string) => names[key] ?? key.slice(2);

describe('团队名', () => {
  it('有共同势力时用势力名', () => {
    const side = { parties: ['a:1'], factionID: 500001 };
    expect(teamName(side, new Map(), partyName, i18n)).toBe('Team Caldari State');
  });

  it('否则用人数最多的联盟/军团；名字还没取到时先用 ID', () => {
    const pilots = new Map([
      ['a:1', 1],
      ['a:2', 4],
    ]);
    expect(teamName({ parties: ['a:1', 'a:2'] }, pilots, partyName, i18n)).toBe('Team 2');
    expect(teamName({ parties: ['a:1'] }, pilots, partyName, i18n)).toBe(
      'Team Goonswarm Federation',
    );
  });
});
