import { describe, expect, it } from 'vitest';
import { LogParser, listenerIdFromFileName, parseLogStream, parseLogText } from '../parser';
import { parseActor, toPlain } from '../markup';

// 全部是合成夹具：结构取自真实日志的写法，名字、数值均为虚构。
const W = '<color=0x77ffffff><font size=10>';
const rec = (time: string, type: string, body: string) => `[ 2026.01.01 ${time} ] (${type}) ${body}`;
const dmg = (dir: 'to' | 'from', n: number, target: string, tail: string) =>
  `<color=0x${dir === 'to' ? 'ff00ffff' : 'ffcc0000'}><b>${n}</b> ${W}${dir}</font> <b><color=0xffffffff>${target}</b><font size=10>${W} - ${tail}`;

const HEADER_EN = ['------------------------------------------------------------', '  Gamelog', '  Listener: Test Pilot', '  Session Started: 2026.01.01 12:00:00', '------------------------------------------------------------'];
const HEADER_ZH = ['------------------------------------------------------------', '  游戏记录', '  收听者: 测试飞行员', '  进程开始: 2026.01.01 12:00:00', '------------------------------------------------------------'];

const parse = (lines: string[], name = '20260101_120000_111.txt') => parseLogText(lines.join('\r\n'), name);

describe('header', () => {
  it('reads english header, file-name id and session start as UTC', () => {
    const p = parse(HEADER_EN);
    expect(p).toMatchObject({ listenerName: 'Test Pilot', listenerId: 111, lang: 'en', headerCount: 1, anonymous: false });
    expect(p.sessionStart).toBe(Date.UTC(2026, 0, 1, 12, 0, 0));
  });
  it('reads chinese header', () => {
    expect(parse(HEADER_ZH)).toMatchObject({ listenerName: '测试飞行员', lang: 'zh' });
  });
  it('falls back to the file-name id when the listener line is missing', () => {
    const p = parse(['------', '  游戏记录', '  进程开始: 2026.01.01 12:00:00', '------'], '20260101_120000_222.txt');
    expect(p.listenerName).toBeUndefined();
    expect(p.listenerId).toBe(222);
    expect(p.anonymous).toBe(false);
  });
  it('flags logs with neither listener nor id as anonymous', () => {
    expect(parse(['------', '  Gamelog', '------'], '20260101_120000.txt').anonymous).toBe(true);
  });
  it('extracts ids from file names', () => {
    expect(listenerIdFromFileName('20260614_190311_94475355.txt')).toBe(94475355);
    expect(listenerIdFromFileName('20260614_190311.txt')).toBeUndefined();
  });
  it('counts a repeated header block', () => {
    expect(parse([...HEADER_EN, ...HEADER_EN]).headerCount).toBe(2);
  });
});

describe('damage', () => {
  it('parses outgoing damage with module and quality, NPC without tags', () => {
    const p = parse([...HEADER_EN, rec('12:00:01', 'combat', dmg('to', 1234, 'Angel Dreadnought', 'Hexa 2500mm Repeating Cannon II - Penetrates'))]);
    expect(p.events).toHaveLength(1);
    expect(p.events[0]).toMatchObject({
      kind: 'dmgOut',
      amount: 1234,
      quality: 'penetrates',
      module: 'Hexa 2500mm Repeating Cannon II',
      who: { name: 'Angel Dreadnought' },
      t: Date.UTC(2026, 0, 1, 12, 0, 1),
    });
  });
  it('parses incoming damage without a weapon (NPC)', () => {
    const p = parse([rec('12:00:02', 'combat', dmg('from', 77, 'Gist Seraphim', 'Grazes'))]);
    expect(p.events[0]).toMatchObject({ kind: 'dmgIn', amount: 77, quality: 'grazes', module: undefined });
  });
  it('parses player target markup and all quality words', () => {
    const q: Record<string, string> = { Wrecks: 'wrecks', Smashes: 'smashes', Penetrates: 'penetrates', Hits: 'hits', 'Glances Off': 'glances', Grazes: 'grazes' };
    const lines = Object.keys(q).map((k, i) => rec(`12:00:0${i}`, 'combat', dmg('to', 10, 'Some Pilot[ABCD](Bellicose)', `Ogre II - ${k}`)));
    const p = parse(lines);
    expect(p.events.map((e) => e.quality)).toEqual(Object.values(q));
    expect(p.events[0].who).toEqual({ name: 'Some Pilot', ticker: 'ABCD', ship: 'Bellicose' });
  });
  it('parses chinese damage and takes the English hint name', () => {
    const body =
      `<color=0xff00ffff><b>238</b> ${W}对</font> <b><color=0xffffffff><localized hint="Minedrill Expedition Frigate">矿钻勘探队护卫舰</b><font size=10>${W} - <localized hint="Scourge Rage Rocket">鞭挞狂乱火箭</localized> - 命中`;
    const p = parse([...HEADER_ZH, rec('12:00:03', 'combat', body)]);
    expect(p.events[0]).toMatchObject({ kind: 'dmgOut', amount: 238, quality: 'hits', module: 'Scourge Rage Rocket', who: { name: 'Minedrill Expedition Frigate' } });
  });
  it('parses chinese incoming damage; unknown quality words are reported, not guessed', () => {
    const ok = `<color=0xffcc0000><b>32</b> ${W}来自</font> <b><color=0xffffffff>古斯塔斯岗哨炮</b><font size=10>${W} - 轻轻擦过`;
    const bad = `<color=0xffcc0000><b>32</b> ${W}来自</font> <b><color=0xffffffff>古斯塔斯岗哨炮</b><font size=10>${W} - 神秘词`;
    const p = parse([rec('12:00:03', 'combat', ok), rec('12:00:04', 'combat', bad)]);
    expect(p.events).toHaveLength(1);
    expect(p.events[0]).toMatchObject({ kind: 'dmgIn', quality: 'grazes' });
    expect([...p.unknown.keys()][0]).toContain('quality? 神秘词');
  });
  it('strips thousands separators', () => {
    const p = parse([rec('12:00:05', 'combat', dmg('to', 1, 'X', 'Hits').replace('<b>1</b>', '<b>1,234</b>'))]);
    expect(p.events[0].amount).toBe(1234);
  });
});

describe('miss', () => {
  it('parses english outgoing, incoming and drone misses', () => {
    const p = parse([
      rec('12:00:01', 'combat', 'Your Heavy Missile misses Gist Cherubim completely - Heavy Missile'),
      rec('12:00:02', 'combat', 'Gist Seraphim misses you completely'),
      rec('12:00:03', 'combat', 'Warrior II belonging to Some Owner misses you completely - Warrior II'),
      rec('12:00:04', 'combat', 'Your group of Hexa 2500mm Repeating Cannon II misses Gist Cherubim completely - Hexa 2500mm Repeating Cannon II'),
    ]);
    expect(p.events.map((e) => e.kind)).toEqual(['missOut', 'missIn', 'missIn', 'missOut']);
    expect(p.events[0]).toMatchObject({ who: { name: 'Gist Cherubim' }, module: 'Heavy Missile' });
    expect(p.events[2].who).toMatchObject({ name: 'Warrior II', owner: 'Some Owner' });
    expect(p.events[3].module).toBe('Hexa 2500mm Repeating Cannon II');
  });
  it('parses chinese misses', () => {
    const p = parse([
      rec('12:00:01', 'combat', '古斯塔斯岗哨炮完全没有打中你'),
      rec('12:00:02', 'combat', '你的一组Nmm磁轨炮 II完全没有打中骨刺阿维伊 - 磁轨炮'),
    ]);
    expect(p.events.map((e) => e.kind)).toEqual(['missIn', 'missOut']);
    expect(p.events[0].who?.name).toBe('古斯塔斯岗哨炮');
  });
});

describe('energy and remote support', () => {
  it('parses neut direction from the colour code and drain direction from from/to', () => {
    const neut = (c: string, tail: string) => `<color=0x${c}><b>450 GJ</b>${W} energy neutralized </font><b><color=0xffffffff>${tail}`;
    const p = parse([
      rec('12:00:01', 'combat', neut('ff7fffff', 'Angel Dreadnought</b>' + W + ' - Medium Energy Neutralizer II</font>')),
      rec('12:00:02', 'combat', neut('ffe57f7f', 'Angel Dreadnought</b>' + W + ' - Angel Dreadnought</font>')),
      rec('12:00:03', 'combat', `<color=0xff7fffff><b>+10 GJ</b>${W} energy drained from </font><b><color=0xffffffff>Foo</b>`),
      rec('12:00:04', 'combat', `<color=0xffe57f7f><b>-25 GJ</b>${W} energy drained to </font><b><color=0xffffffff>Foo</b>`),
    ]);
    expect(p.events.map((e) => [e.kind, e.amount])).toEqual([['neutOut', 450], ['neutIn', 450], ['nosOut', 10], ['nosIn', 25]]);
    expect(p.events[0].module).toBe('Medium Energy Neutralizer II');
  });
  it('parses remote repair/cap both ways and both name styles', () => {
    const rep = (n: number, what: string, dir: string, tail: string) => `<color=0xffccff66><b>${n}</b>${W} remote ${what} ${dir} </font><b><color=0xffffffff>${tail}`;
    const p = parse([
      rec('12:00:01', 'combat', rep(300, 'shield boosted', 'by', `<fontsize=14><b><color=0xFFf39c12>Augoror</color><b> <fontsize=14><color=0xFFf1c40f>↹</b>${W} - Large Remote Shield Booster II</font>`)),
      rec('12:00:02', 'combat', rep(220, 'armor repaired', 'to', '<fontsize=14><color=0xFFecf0f1><b> <u>Deacon</u></b></color> │ </fontsize><color=0xFF2ecc71><fontsize=12><b>[WAFFH]<color=0xFFffffff></b></fontsize><fontsize=12><b><color=0xFF2980b9> [EOL.]</color></b></fontsize> <fontsize=10><color=0xFF95a5a6><i>Pilot Two</i></color></fontsize></b></fontsize>')),
      rec('12:00:03', 'combat', rep(15, 'capacitor transmitted', 'by', 'Scimitar ↹')),
    ]);
    expect(p.events[0]).toMatchObject({ kind: 'repIn', layer: 'shield', amount: 300, who: { name: 'Augoror', ship: 'Augoror' }, module: 'Large Remote Shield Booster II' });
    expect(p.events[1]).toMatchObject({ kind: 'repOut', layer: 'armor', who: { name: 'Pilot Two', ship: 'Deacon', ticker: 'WAFFH', alliance: 'EOL.' } });
    expect(p.events[2]).toMatchObject({ kind: 'capIn', amount: 15 });
    expect(p.events[2].layer).toBeUndefined();
  });
});

describe('ewar, bounty and everything else', () => {
  it('parses scram/disrupt/ecm and speech names', () => {
    const p = parse([
      rec('12:00:01', 'combat', `<color=0xffffffff><b>Warp scramble attempt</b> ${W}from</font> <color=0xffffffff><b>Angel Dreadnought</b> ${W}to <b><color=0xffffffff></font>you!`),
      rec('12:00:02', 'combat', `<color=0xffffffff><b>Warp disruption attempt</b> ${W}from</font> <b>you</b> ${W}to <b>Foo Pilot</b>`),
      rec('12:00:03', 'combat', `${W}You're</font> <color=0xffffffff><b>jammed</b> ${W}by</font> <color=0xffffffff><b><fontsize=10><color=0xFF95a5a6>⌈<i>救命！</i>⌋</color></fontsize>${W} - Phase Inverter</font>`),
      rec('12:00:04', 'combat', `<b>Warp scramble attempt</b> from Foo to Bar Pilot`),
      rec('12:00:05', 'combat', '来自 锚定的达玛维克级 试图跃迁扰频 你！'),
      rec('12:00:06', 'combat', '你试图跃迁扰断 Brutix │ [AAA] [BBB] 某人 ⌈某人⌋ ↹'),
      rec('12:00:07', 'combat', 'Loki │ [AAA] [BBB] x ⌈甲⌋ ↹ 试图跃迁扰断 你！'),
      rec('12:00:08', 'combat', '来自 Enyo │ [AAA] [BBB] y ⌈乙⌋ ↹ 试图跃迁扰频 Heretic │ [CCC] [DDD] z ⌈丙⌋ ↹'),
    ]);
    expect(p.events.map((e) => [e.kind, e.ewar])).toEqual([['ewarIn', 'scram'], ['ewarOut', 'disrupt'], ['ewarIn', 'ecm'], ['ewarOther', 'scram'], ['ewarIn', 'scram'], ['ewarOut', 'disrupt'], ['ewarIn', 'disrupt'], ['ewarOther', 'scram']]);
    expect(p.events[2].who).toMatchObject({ name: '救命！', speech: true });
    expect(p.events[2].module).toBe('Phase Inverter');
  });
  it('parses bounty lines and ignores other line types but counts them', () => {
    const p = parse([
      rec('12:00:01', 'bounty', `<font size=12><b><color=0xff00aa00>1,300,000 ISK</b>${W} added to next bounty payout (payment adjusted)`),
      rec('12:00:02', 'notify', 'You cannot do that while warping.'),
      rec('12:00:03', 'hint', 'Attempting to join a channel'),
    ]);
    expect(p.events).toEqual([expect.objectContaining({ kind: 'bounty', amount: 1300000 })]);
    expect(Object.fromEntries(p.lineTypes)).toEqual({ bounty: 1, notify: 1, hint: 1 });
  });
  it('counts unrecognised combat lines by template instead of dropping them silently', () => {
    const p = parse([
      rec('12:00:01', 'combat', 'Totally new line 42 happened'),
      rec('12:00:02', 'combat', 'Totally new line 99 happened'),
    ]);
    expect(p.events).toHaveLength(0);
    expect(p.unknown.get('combat: Totally new line N happened')).toBe(2);
  });
  it('joins continuation lines to the previous record (names spanning lines)', () => {
    const p = parse([
      rec('12:00:01', 'combat', `<color=0xffcc0000><b>5</b> ${W}from</font> <b><color=0xffffffff>Big`),
      'Name Ship</b>',
      '',
      `<font size=10>${W} - Hits`,
    ]);
    expect(p.events[0]).toMatchObject({ kind: 'dmgIn', amount: 5, who: { name: 'Big Name Ship' } });
  });
  it('keeps file order for events in the same second', () => {
    const p = parse([rec('12:00:01', 'combat', dmg('to', 1, 'A', 'Hits')), rec('12:00:01', 'combat', dmg('to', 2, 'A', 'Hits'))]);
    expect(p.events.map((e) => [e.t, e.seq, e.amount])).toEqual([[Date.UTC(2026, 0, 1, 12, 0, 1), 0, 1], [Date.UTC(2026, 0, 1, 12, 0, 1), 1, 2]]);
  });
  it('handles empty input', () => {
    const p = parseLogText('', 'x.txt');
    expect(p.events).toEqual([]);
    expect(p.anonymous).toBe(true);
  });
});

describe('real-log quirks', () => {
  it('parses deflected damage and collapses the duplicated weapon/quality segment', () => {
    const body = dmg('to', 4291, 'J100000 - Some Citadel[TICK](Athanor)', 'Veles Disintegrator - Hits - Veles Disintegrator - Hits (<b>4291</b> deflected)');
    const p = parse([rec('12:00:01', 'combat', body)]);
    expect(p.events[0]).toMatchObject({ kind: 'dmgOut', amount: 4291, deflected: 4291, quality: 'hits', module: 'Veles Disintegrator', who: { name: 'J100000 - Some Citadel', ship: 'Athanor' } });
  });
  it('keeps grammar words that an unclosed localized tag swallows', () => {
    const body = '你的一组<localized hint="150mm Railgun II">150mm磁轨炮 II完全没有打中<localized hint="Splinter Alvi">骨刺阿维伊 - <localized hint="150mm Railgun II">150mm磁轨炮 II</localized>';
    const p = parse([rec('12:00:01', 'combat', body)]);
    expect(p.events[0]).toMatchObject({ kind: 'missOut', who: { name: 'Splinter Alvi' }, module: '150mm Railgun II' });
  });
  it('parses incoming misses with a module, our ECM on others, and chinese bounty', () => {
    const p = parse([
      rec('12:00:01', 'combat', 'Duke Wesson完全没有打中你 - Mega Pulse Laser II'),
      rec('12:00:02', 'combat', '<b>Tengu ↹ jammed</b><font size=10> - Standup Variable Spectrum ECM I</font>'),
      rec('12:00:04', 'combat', 'Your target locks broken by Praxis ↹ - Burst Jammer II'),
      rec('12:00:03', 'bounty', '<b>1,200 星币</b>添加到下一次赏金支付（支付额调整）'),
    ]);
    expect(p.events.map((e) => e.kind)).toEqual(['missIn', 'ewarOut', 'ewarIn', 'bounty']);
    expect(p.events[0].module).toBe('Mega Pulse Laser II');
    expect(p.events[2]).toMatchObject({ ewar: 'ecm', module: 'Burst Jammer II' });
    expect(p.events[3].amount).toBe(1200);
  });
});

describe('markup helpers', () => {
  it('toPlain prefers the localized hint and folds whitespace', () => {
    expect(toPlain('<b>a</b>  <localized hint="Foo">福</localized>\n b &amp; c')).toBe('a Foo b & c');
  });
  it('parseActor covers the known name forms', () => {
    expect(parseActor('Hawk ↹')).toEqual({ name: 'Hawk', ship: 'Hawk' });
    expect(parseActor('⌈hello⌋')).toEqual({ name: 'hello', speech: true });
    expect(parseActor('Plain Name')).toEqual({ name: 'Plain Name' });
  });
});

describe('streaming', () => {
  const lines = [...HEADER_EN, rec('12:00:01', 'combat', dmg('to', 11, 'A', 'Hits')), rec('12:00:02', 'combat', dmg('from', 22, 'B', 'Grazes'))];
  const text = lines.join('\r\n') + '\r\n';
  it('gives the same result for any chunking, including splits inside CRLF and lines', () => {
    const whole = parseLogText(text, '20260101_120000_111.txt');
    for (const size of [1, 2, 3, 7, 50, 500]) {
      const p = new LogParser('20260101_120000_111.txt');
      for (let i = 0; i < text.length; i += size) p.feed(text.slice(i, i + size));
      const got = p.finish();
      expect(got.events).toEqual(whole.events);
      expect(got.listenerName).toBe('Test Pilot');
    }
  });
  it('parses a byte stream, even when a multi-byte character is cut between chunks', async () => {
    const bytes = new TextEncoder().encode('\uFEFF' + [...HEADER_ZH, rec('12:00:01', 'combat', '古斯塔斯岗哨炮完全没有打中你')].join('\n'));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 5) c.enqueue(bytes.slice(i, i + 5));
        c.close();
      },
    });
    const p = await parseLogStream(stream, '20260101_120000_333.txt');
    expect(p.listenerName).toBe('测试飞行员');
    expect(p.events[0]).toMatchObject({ kind: 'missIn', who: { name: '古斯塔斯岗哨炮' } });
  });
  it('refuses to be fed after finish', () => {
    const p = new LogParser();
    p.finish();
    expect(() => p.feed('x')).toThrow();
  });
});
