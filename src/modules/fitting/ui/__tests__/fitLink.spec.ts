import { describe, expect, it, vi } from 'vitest';
import { detectImportFormat } from '../../domain/importDetect';
import { normalizeDna } from '../../domain/dna';
import { readFitText } from '../fitLink';

const importFit = vi.hoisted(() => vi.fn());
vi.mock('@/modules/fitting/domain/engine/client', () => ({ getEngineClient: () => ({ importFit }) }));
vi.mock('../loadExportDetails', () => ({ loadExportDetails: async () => undefined }));

const DNA = '587:2889;3:178;120::';
/** 游戏保存后的写法 */
const SAVED = `<font size="15" color="#bfffffff">看这个 </font><font size="15" color="#ffd98d00"><a href="fitting:${DNA}">我的裂谷</a></font>`;

describe('游戏保存过的装配链接', () => {
  it('装配工具能认出并取出 DNA', () => {
    expect(detectImportFormat(SAVED)).toBe('dna');
    expect(normalizeDna(SAVED)).toBe(DNA);
    expect(normalizeDna(`<a href=fitting:${DNA}>x</a>`)).toBe(DNA);
    expect(normalizeDna(`<url=fitting:${DNA}>x</url>`)).toBe(DNA);
  });

  it('做链接时连名字一起读', async () => {
    expect(await readFitText(SAVED)).toEqual({ dna: DNA, ship: 587, name: '我的裂谷', skipped: [] });
    expect(await readFitText('587:2889;3')).toMatchObject({ dna: '587:2889;3::', ship: 587 });
  });
});

it('EFT 交给引擎读，认不出的物品报出来；别的文字不当装配', async () => {
  importFit.mockResolvedValue({
    fit: {
      ship: { type_id: 587 },
      items: [{ type_id: 2889, slot: { type: 'high', index: 0 }, state: 'Active' }],
    },
    skipped: ['不存在的装备'],
  });
  expect(await readFitText('[Rifter, 示例]\n\n200mm AutoCannon II')).toEqual({
    dna: '587:2889;1::',
    ship: 587,
    name: '示例',
    skipped: ['不存在的装备'],
  });
  expect(await readFitText('随便写的字')).toBeUndefined();
  expect(importFit).toHaveBeenCalledOnce();
});
