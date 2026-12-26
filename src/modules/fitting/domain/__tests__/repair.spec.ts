import { describe, expect, it } from 'vitest';
import { dominantRepairLayer } from '../repair';

const rate = (hp: number, ehp = hp) => ({ hp, ehp });

describe('维修栏默认显示的层', () => {
  it('按当前单位取最大的，护盾回充也算；都没有时是护盾回充', () => {
    const repairs = {
      shield: rate(50, 120),
      armor: rate(80, 100),
      hull: rate(0),
      passiveShield: rate(10),
    };
    expect(dominantRepairLayer(repairs, 'hp')).toBe('armor');
    expect(dominantRepairLayer(repairs, 'ehp')).toBe('shield');
    expect(dominantRepairLayer({ ...repairs, passiveShield: rate(200) }, 'hp')).toBe(
      'passiveShield',
    );
    const none = { shield: rate(0), armor: rate(0), hull: rate(0), passiveShield: rate(0) };
    expect(dominantRepairLayer(none, 'hp')).toBe('passiveShield');
  });
});
