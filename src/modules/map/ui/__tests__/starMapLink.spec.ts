import { expect, it } from 'vitest';
import { insideOf, starMapOf, starMapOfArea } from '../starMapLink';

it('没有二维位置的星系打开 3D 星图', () => {
  expect(starMapOf(30000142, [0, 0]).query).toEqual({ system: 30000142 });
  expect(starMapOf(31000005).query).toEqual({ system: 31000005, view: '3d' });
});

it('星域和星座打开星图上的那一片', () => {
  expect(starMapOfArea({ kind: 'region', id: 10000002 }, false)).toEqual({
    name: 'map',
    query: { region: 10000002 },
  });
  expect(starMapOfArea({ kind: 'region', id: 11000001 }, true).query).toEqual({
    region: 11000001,
    view: '3d',
  });
});

it('进到星系里面，可以带上选中的实体', () => {
  expect(insideOf(30000142)).toEqual({ name: 'map', params: { inside: 30000142 } });
  expect(insideOf(30000142, 50001248)).toEqual({
    name: 'map',
    params: { inside: 30000142 },
    query: { select: 50001248 },
  });
});
