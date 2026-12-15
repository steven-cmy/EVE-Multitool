import { describe, expect, it } from 'vitest';
import { parseLogText } from '../parser';

/**
 * 中文（欧服，开启“重要名称：英文替换”）的远程维修、吸电、毁电行。
 * “真实”一组取自真实样本，玩家名已替换；“构造”一组没有真实样本，
 * 关键词取自 PELD（PyEveLiveDPS，GPL-3.0）的中文句式表，句式其余部分按英文行的结构补出，
 * 拿到真实样本后应替换成原行。
 */
const head = ['------', '  游戏记录', '  收听者: Pilot One', '  进程开始: 2026.12.06 00:31:03', '------'];
const line = (body: string) => `[ 2026.12.06 01:31:16 ] (combat) ${body}`;
const parse = (...bodies: string[]) => parseLogText([...head, ...bodies.map(line)].join('\r\n'), '20261206_003103_1.txt');

describe('中文电量与维修行（真实样本）', () => {
  it('远程护盾回充增量：至=给出（含 0 值与引号标签写法），由=收到', () => {
    const log = parse(
      "<color=0xffccff66><b>136</b><color=0x77ffffff><font size=10>远程护盾回充增量至</font><b><color=0xffffffff><color=0xFFFF8C00><b>Ally One</b></color>'111'(Stiletto*)</b><color=0x77ffffff><font size=10> - Gistum C-Type Medium Remote Shield Booster*</font>",
      "<color=0xffccff66><b>0</b><color=0x77ffffff><font size=10>远程护盾回充增量至</font><b><color=0xffffffff><color=0xFFFF8C00><b>Ally One</b></color>'111'(Stiletto*)</b><color=0x77ffffff><font size=10> - Pithum C-Type Medium Remote Shield Booster*</font>",
      '<color=0xffccff66><b>532</b><color=0x77ffffff><font size=10>远程护盾回充增量由</font><b><color=0xffffffff><color=0xFFFF8C00><b>Ally Two</b></color> Scimitar*</b><color=0x77ffffff><font size=10> - Large S95a Scoped Remote Shield Booster*</font>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.layer, e.amount])).toEqual([['repOut', 'shield', 136], ['repOut', 'shield', 0], ['repIn', 'shield', 532]]);
    expect(log.events[0].who).toMatchObject({ name: 'Ally One', ticker: '111', ship: 'Stiletto*' });
    expect(log.events[0].module).toBe('Gistum C-Type Medium Remote Shield Booster*');
  });

  it('被吸取到：-N GJ，是被对方吸走', () => {
    const log = parse(
      '<color=0xffe57f7f><b>-9 GJ</b><color=0x77ffffff><font size=10>被吸取到</font><b><color=0xffffffff><color=0xFFFF8C00><b>Foe One</b></color> Atron*</b><color=0x77ffffff><font size=10> - Small Knave Scoped Energy Nosferatu*</font>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events[0]).toMatchObject({ kind: 'nosIn', amount: 9, module: 'Small Knave Scoped Energy Nosferatu*' });
  });

  it('能量中和：N GJ，颜色决定方向，0 值也有', () => {
    const log = parse(
      "<color=0xffe57f7f><b>68 GJ</b><color=0x77ffffff><font size=10>能量中和</font><b><color=0xffffffff><color=0xFFFF8C00><b>Foe Two</b></color>'AAA 771 BB'(Nighthawk*)</b><color=0x77ffffff><font size=10> - Medium Gremlin Compact Energy Neutralizer*</font>",
      '<color=0xffe57f7f><b>0 GJ</b><color=0x77ffffff><font size=10>能量中和</font><b><color=0xffffffff>Awakened Upholder*</b><color=0x77ffffff><font size=10> - Awakened Upholder*</font>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.amount])).toEqual([['neutIn', 68], ['neutIn', 0]]);
  });

  it('无人机 miss：“击中”写法，主人的无人机', () => {
    const log = parse('Owner One的Warrior II*完全没有击中你 - Warrior II*');
    expect(log.unknown.size).toBe(0);
    expect(log.events[0]).toMatchObject({ kind: 'missIn', module: 'Warrior II*', who: { name: 'Warrior II*', owner: 'Owner One' } });
  });
});

describe('中文远程维修与电容（构造样本，未经真实样本核对）', () => {
  it('远程装甲、结构维修：至=给出，由=收到', () => {
    const log = parse(
      '<color=0xff00ffff><b>300</b> <color=0x77ffffff><font size=10>远程装甲维修量至</font> <b><color=0xffffffff>Friend A</b><font size=10> - Large Remote Armor Repairer II*</font>',
      '<color=0xff00ffff><b>200</b> <color=0x77ffffff><font size=10>远程结构维修量由</font> <b><color=0xffffffff>Friend B</b>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.layer, e.amount])).toEqual([['repOut', 'armor', 300], ['repIn', 'hull', 200]]);
  });

  it('传电：远程电容传输至=给出，远程电容传输量由=收到', () => {
    const log = parse(
      '<color=0xff00ffff><b>123</b> <color=0x77ffffff><font size=10>远程电容传输至</font> <b><color=0xffffffff>Friend A</b>',
      '<color=0xff00ffff><b>88</b> <color=0x77ffffff><font size=10>远程电容传输量由</font> <b><color=0xffffffff>Friend B</b>',
    );
    expect(log.events.map((e) => [e.kind, e.amount])).toEqual([['capOut', 123], ['capIn', 88]]);
  });

  it('吸到（+N GJ 被从 X）', () => {
    const log = parse('<color=0xffccffff><b>+15 GJ</b><color=0x77ffffff><font size=10> 能量被从 </font><b><color=0xffffffff>Foe A</b>');
    expect(log.events[0]).toMatchObject({ kind: 'nosOut', amount: 15 });
  });
});
