import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatEft, mergeItemCounts, parseEft } from '../eft';

const fixtureDirs = [
  '01-vargur-rdf',
  '02-hawk-missile',
  '03-ishtar-drones',
  '04-loki-command',
  '05-khizriel-turret',
];

const readFixture = (dir: string): string =>
  readFileSync(join(process.cwd(), 'src/modules/fitting/domain/__tests__/fixtures', dir, 'fit.eft'), 'utf8')
    .replace(/\r\n/g, '\n');

const allItems = (dir: string) => parseEft(readFixture(dir)).blocks.flat();

describe('parseEft / 五个标准装配', () => {
  it.each(fixtureDirs)('%s 能解析出舰船名和多个物品块', (dir) => {
    const fit = parseEft(readFixture(dir));
    expect(fit.shipName.length).toBeGreaterThan(0);
    expect(fit.blocks.length).toBeGreaterThanOrEqual(3);
    expect(allItems(dir).length).toBeGreaterThan(10);
  });

  it('Vargur 的突变块有 5 个，属性值解析正确', () => {
    const fit = parseEft(readFixture('01-vargur-rdf'));
    expect(fit.mutations).toHaveLength(5);
    expect(fit.mutations[0]).toMatchObject({
      index: 1,
      baseName: 'Corpus X-Type Large Armor Repairer',
      mutaplasmidName: 'Unstable Large Armor Repairer Mutaplasmid',
    });
    expect(
      fit.mutations[0]?.attributes.find((entry) => entry.name === 'armorDamageAmount')?.value,
    ).toBe(1646.644);
    expect(fit.mutations.every((mutation) => mutation.attributes.length > 0)).toBe(true);
  });

  it('Hawk / Ishtar 的空槽行被保留', () => {
    expect(allItems('02-hawk-missile').some((item) => /Empty High slot/i.test(item.name))).toBe(
      true,
    );
    expect(allItems('03-ishtar-drones').some((item) => /Empty High slot/i.test(item.name))).toBe(
      true,
    );
  });

  it('Ishtar 的中文装配名被保留', () => {
    const fit = parseEft(readFixture('03-ishtar-drones'));
    expect(fit.fitName.length).toBeGreaterThan(0);
  });

  it('装备行的弹药与突变编号被解析', () => {
    const hawk = parseEft(readFixture('02-hawk-missile'));
    const launcher = hawk.blocks
      .flat()
      .find((item) => item.name === 'Light Missile Launcher II');
    expect(launcher?.charge).toBe('Scourge Fury Light Missile');

    const vargur = parseEft(readFixture('01-vargur-rdf'));
    expect(vargur.blocks.flat().some((item) => item.mutationIndex === 1)).toBe(true);
  });
});

describe('formatEft / 往返', () => {
  it.each(fixtureDirs)('%s 往返后与原文一致（含空行和突变块）', (dir) => {
    const raw = readFixture(dir);
    const roundTrip = formatEft(parseEft(raw));
    expect(roundTrip.trimEnd()).toBe(raw.trimEnd());
  });

  it('Windows 换行也能往返', () => {
    const raw = readFixture('02-hawk-missile');
    const crlf = raw.replace(/\n/g, '\r\n');
    expect(formatEft(parseEft(crlf)).trimEnd()).toBe(raw.trimEnd());
  });

  it('解析 `/offline` 后缀并在导出时保留', () => {
    const text = '[Rifter, Test]\n\n200mm AutoCannon II /offline\n';
    const fit = parseEft(text);
    expect(fit.blocks[0]?.[0]?.offline).toBe(true);
    expect(formatEft(fit)).toContain('/offline');
  });
});

describe('mergeItemCounts', () => {
  it('把 `Name xN` 合并成数量', () => {
    const items = parseEft(
      '[Rifter, Test]\n\nAcolyte II x5\nAcolyte II x2\nVespa EC-600 x1\n',
    ).blocks.flat();
    const merged = mergeItemCounts(items);
    expect(merged.find((entry) => entry.item.name === 'Acolyte II')?.count).toBe(7);
    expect(merged.find((entry) => entry.item.name === 'Vespa EC-600')?.count).toBe(1);
  });
});
