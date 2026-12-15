import { describe, expect, it } from 'vitest';
import { parseLines } from '../parse';

const items = (text: string) => parseLines(text).lines.map((line) => [line.name, line.quantity]);

describe('物品栏列', () => {
  it('带体积、元等级、科技等级列时数量取第 2 列', () => {
    expect(
      items(
        [
          'Hammerhead II\t5\tCombat Drone\tDrone\t\t\t50 m3',
          'Sleeper Data Library\t1080\tSleeper Components\t\t\t10.82 m3',
          '200mm AutoCannon I\t1\tProjectile Weapon\tModule\tSmall\tHigh\t5 m3\t1',
          'Large Shield Extender II\t1\tShield Extender\tModule\t\tMedium\t10 m3\t5\t2',
          'Warrior II\t12\tCombat Drone\tDrone\t\t\t5 m3\t5\t2',
          'Tritanium\t1000\tMineral\tMaterial\t\t\t10 m3\t0\t1',
        ].join('\n'),
      ),
    ).toEqual([
      ['Hammerhead II', 5],
      ['Sleeper Data Library', 1080],
      ['200mm AutoCannon I', 1],
      ['Large Shield Extender II', 1],
      ['Warrior II', 12],
      ['Tritanium', 1000],
    ]);
  });

  it('没有数量、没有体积列的真实物品行仍是 ×1（不按列数或空列猜表头）', () => {
    expect(
      items(
        [
          'Rifter\t\tFrigate\tShip',
          'Rifter\t\t\t\t',
          'Rifter\t\tFrigate\tShip\t\t',
          'Tritanium\t\tMineral\tMaterial',
          'Large Shield Extender II\t\tShield Extender\tModule',
        ].join('\n'),
      ),
    ).toEqual([
      ['Rifter', 1],
      ['Rifter', 1],
      ['Rifter', 1],
      ['Tritanium', 1],
      ['Large Shield Extender II', 1],
    ]);
  });

  it('工业窗口的固定表头与钱包里认不出的行不当成物品', () => {
    expect(
      items(
        [
          'Item\tRequired\tAvailable\tEst. Unit price\ttypeID',
          'Plasma Thruster\t30\t0\t75199.17\t11530',
          'Morphite\t38\t0\t10558.3\t11399',
          '2014.01.04 05:49:31\tMarket Escrow\t-251.00 ISK\t325.22 ISK\tMarket escrow authorized by: Me',
        ].join('\n'),
      ),
    ).toEqual([
      ['Plasma Thruster', 30],
      ['Morphite', 38],
    ]);
  });
});
