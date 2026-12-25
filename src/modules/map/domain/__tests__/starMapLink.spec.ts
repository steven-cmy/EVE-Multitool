import { expect, it } from 'vitest';
import { starMapOf } from '../starMapLink';

it('没有二维位置的星系打开 3D 星图', () => {
  expect(starMapOf(30000142, [0, 0]).query).toEqual({ system: 30000142 });
  expect(starMapOf(31000005).query).toEqual({ system: 31000005, view: '3d' });
});
