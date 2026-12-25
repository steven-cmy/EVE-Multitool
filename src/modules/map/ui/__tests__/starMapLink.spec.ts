import { afterEach, expect, it } from 'vitest';
import { mapMemory, type StarMemory } from '../mapMemory';
import { starMapOf, starMapOfArea } from '../starMapLink';

afterEach(() => {
  mapMemory.star = undefined;
});

it('没有二维位置的星系打开 3D 星图', () => {
  expect(starMapOf(30000142, [0, 0]).query).toEqual({ system: 30000142 });
  expect(starMapOf(31000005).query).toEqual({ system: 31000005, view: '3d' });
});

it('回到星图时留着路线；同一个星系时和离开时完全一样', () => {
  const query = { system: '30000142', tab: 'route', from: '30000142', view: '3d' };
  mapMemory.star = { query } as unknown as StarMemory;
  expect(starMapOf(30000142, [0, 0]).query).toEqual(query);
  expect(starMapOf(30002187, [0, 0]).query).toEqual({
    system: 30002187,
    from: '30000142',
    view: '3d',
  });
  expect(starMapOfArea({ kind: 'region', id: 10000002 }, false).query).toEqual({
    region: 10000002,
    from: '30000142',
    view: '3d',
  });
});
