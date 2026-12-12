import { describe, expect, it } from 'vitest';
import { parseLogText } from '../parser';

/**
 * 中文的远程维修、传电、吸电行。
 * 这些是**构造**的：关键词取自 PELD（PyEveLiveDPS，GPL-3.0）的中文句式表，没有对应的真实中文样本，
 * 句式其余部分（空格、模块段）按英文行的结构补出。拿到真实样本后应替换成样本里的原行。
 */
const head = ['------', '  游戏记录', '  收听者: Pilot One', '  进程开始: 2026.11.29 17:09:34', '------'];
const line = (body: string) => `[ 2026.11.29 17:30:00 ] (combat) ${body}`;
const parse = (...bodies: string[]) => parseLogText([...head, ...bodies.map(line)].join('\r\n'), '20261129_170934_1.txt');

describe('中文远程维修与电容（构造样本）', () => {
  it('远程维修：至=给出，由=收到，三层都认', () => {
    const log = parse(
      '<color=0xff00ffff><b>300</b> <color=0x77ffffff><font size=10>远程装甲维修量至</font> <b><color=0xffffffff>Friend A</b><font size=10> - Large Remote Armor Repairer II*</font>',
      '<color=0xff00ffff><b>200</b> <color=0x77ffffff><font size=10>远程结构维修量由</font> <b><color=0xffffffff>Friend B</b>',
      '<color=0xff00ffff><b>150</b> <color=0x77ffffff><font size=10>远程护盾回充增量至</font> <b><color=0xffffffff>Friend A</b>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.layer, e.amount])).toEqual([['repOut', 'armor', 300], ['repIn', 'hull', 200], ['repOut', 'shield', 150]]);
    expect(log.events[0].module).toBe('Large Remote Armor Repairer II*');
  });

  it('传电：远程电容传输至=给出，远程电容传输量由=收到', () => {
    const log = parse(
      '<color=0xff00ffff><b>123</b> <color=0x77ffffff><font size=10>远程电容传输至</font> <b><color=0xffffffff>Friend A</b>',
      '<color=0xff00ffff><b>88</b> <color=0x77ffffff><font size=10>远程电容传输量由</font> <b><color=0xffffffff>Friend B</b>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.amount])).toEqual([['capOut', 123], ['capIn', 88]]);
  });

  it('吸电：被从 X=吸到（+），被吸取到 X=被吸走（-）', () => {
    const log = parse(
      '<color=0xffccffff><b>+15 GJ</b><color=0x77ffffff><font size=10> 能量被从 </font><b><color=0xffffffff>Foe A</b>',
      '<color=0xffe57f7f><b>-20 GJ</b><color=0x77ffffff><font size=10> 能量被吸取到 </font><b><color=0xffffffff>Foe B</b>',
    );
    expect(log.unknown.size).toBe(0);
    expect(log.events.map((e) => [e.kind, e.amount, e.who?.name])).toEqual([['nosOut', 15, 'Foe A'], ['nosIn', 20, 'Foe B']]);
  });
});
