import { describe, expect, it } from 'vitest';
import { parseLogText } from '../parser';
import { detailByTarget } from '../targetDetail';

/**
 * 国服客户端、开了“重要名称：英文替换”时的日志：句式是中文，船名/武器/NPC 名是英文且带 *。
 * 下面的行取自一份真实样本，玩家名已替换。
 */
const SAMPLE = [
  '------------------------------------------------------------',
  '  游戏记录',
  '  收听者: Pilot One',
  '  进程开始: 2026.11.29 17:09:34',
  '------------------------------------------------------------',
  '[ 2026.11.29 17:09:38 ] (hint) 正在尝试加入一个频道',
  '[ 2026.11.29 17:28:30 ] (combat) <color=0xff00ffff><b>858</b> <color=0x77ffffff><font size=10>对</font> <b><color=0xffffffff>Foe Alpha</b><color=0x77ffffff><font size=10>[ABCDE](Harbinger*) - Caldari Navy Inferno Heavy Missile* - </font><b>命中</b>',
  '[ 2026.11.29 17:28:31 ] (combat) <color=0xff00ffff><b>120</b> <color=0x77ffffff><font size=10>对</font> <b><color=0xffffffff>Foe Alpha</b><color=0x77ffffff><font size=10>[ABCDE](Harbinger*) - Caldari Navy Inferno Heavy Missile* - </font><b>轻轻擦过</b>',
  '[ 2026.11.29 17:28:32 ] (combat) <color=0x77ffffff><font size=10>来自</font> <color=0xffffffff><b>Friendly Beta Sacrilege*</b> <color=0xffffffff><b>试图跃迁扰频</b><color=0x77ffffff><font size=10> <b><color=0xffffffff></font>Foe Alpha Harbinger*',
  '[ 2026.11.29 17:28:36 ] (combat) <color=0x77ffffff><font size=10></font> <color=0xffffffff><b>Friendly Beta Sacrilege*</b> <color=0xffffffff><b>试图跃迁扰断</b><color=0x77ffffff><font size=10> <b><color=0xffffffff></font>Foe Alpha Harbinger*',
  '[ 2026.11.29 17:29:36 ] (combat) Foe Gamma完全没有打中你 - Heavy Beam Laser II*',
  '[ 2026.11.29 17:30:00 ] (notify) 无人机与✪#交战',
].join('\r\n');

const parse = async () => parseLogText(SAMPLE, '20261129_170934_1.txt');

describe('国服日志（英文替换）', () => {
  it('每一行都能解析，命中等级词映射正确，没有未识别行', async () => {
    const log = await parse();
    expect(log.lang).toBe('zh');
    expect(log.unknown.size).toBe(0);
    const kinds = log.events.map((e) => e.kind);
    expect(kinds).toEqual(['dmgOut', 'dmgOut', 'ewarOther', 'ewarOther', 'missIn']);
    expect(log.events[0]).toMatchObject({ quality: 'hits', amount: 858, module: 'Caldari Navy Inferno Heavy Missile*' });
    expect(log.events[1].quality).toBe('grazes');
    expect(log.events[0].who).toMatchObject({ name: 'Foe Alpha', ticker: 'ABCDE', ship: 'Harbinger*' });
  });

  it('扰频/扰断两种写法（带不带“来自”）都是“X 点 Y”，被点方也记下来', async () => {
    const log = await parse();
    const [a, b] = log.events.filter((e) => e.kind === 'ewarOther');
    expect(a).toMatchObject({ ewar: 'scram', who: { name: 'Friendly Beta Sacrilege*' } });
    expect(b).toMatchObject({ ewar: 'disrupt', who: { name: 'Friendly Beta Sacrilege*' } });
    expect(a.victim?.name).toContain('Foe Alpha');
  });

  it('miss 行：对方名与武器名（带 *）', async () => {
    const log = await parse();
    expect(log.events[4]).toMatchObject({ kind: 'missIn', who: { name: 'Foe Gamma' }, module: 'Heavy Beam Laser II*' });
  });

  it('第三方对目标的点按“点住的时刻”显示在该目标上', async () => {
    const log = await parse();
    const rows = detailByTarget(log.events.map((event) => ({ char: 'c1', event })), [{ id: 'p', label: 'P', characters: ['c1'] }]);
    const foe = rows.find((r) => r.key.startsWith('Foe Alpha'))!;
    expect(foe.pinnedByOthers.map((p) => [p.by, p.type])).toEqual([['Friendly Beta Sacrilege*', 'scram'], ['Friendly Beta Sacrilege*', 'disrupt']]);
  });
});
