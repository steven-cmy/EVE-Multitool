import { beforeEach, describe, expect, it } from 'vitest';
import { pickLocale, pickText } from '../locale';
import { findOfficialNames, noteOfficialName, originalNames, resetOfficialNames } from '../officialNames';

const RIFTER = { en: 'Rifter', zh: '裂谷级' };
const FLEET = { en: 'Rifter Fleet Issue', zh: '裂谷级海军型' };

beforeEach(resetOfficialNames);

describe('官方名称的原文', () => {
  it('以英文取过的名称能查到原文', () => {
    expect(originalNames('Rifter', 'zh')).toEqual([]);
    expect(pickLocale(RIFTER, 'en')).toBe('Rifter');
    expect(originalNames('Rifter', 'zh')).toEqual(['裂谷级']);
  });

  it('没用英文显示的名称和正文不记', () => {
    pickLocale(RIFTER, 'zh');
    pickText(RIFTER, 'en');
    expect(originalNames('Rifter', 'zh')).toEqual([]);
  });

  it('译名和英文相同或没有译名时为空', () => {
    noteOfficialName({ en: 'Jita', zh: '吉他', de: 'Jita' });
    expect(originalNames('Jita', 'de')).toEqual([]);
    expect(originalNames('Jita', 'fr')).toEqual([]);
  });

  it('不同的东西英文同名时都列出，重复的只记一次', () => {
    noteOfficialName({ en: 'Drone', zh: '无人机' });
    noteOfficialName({ en: 'Drone', zh: '自由无人机' });
    noteOfficialName({ en: 'Drone', zh: '无人机' });
    expect(originalNames('Drone', 'zh')).toEqual(['无人机', '自由无人机']);
  });

  it('同一处取最长的名称', () => {
    noteOfficialName(RIFTER);
    noteOfficialName(FLEET);
    expect(findOfficialNames('2 × Rifter Fleet Issue (Rifter)', 'zh')).toEqual([
      { start: 4, end: 22, originals: ['裂谷级海军型'] },
      { start: 24, end: 30, originals: ['裂谷级'] },
    ]);
  });

  it('只认完整的词，紧挨着中文的也认', () => {
    noteOfficialName(RIFTER);
    expect(findOfficialNames('Rifters', 'zh')).toEqual([]);
    expect(findOfficialNames('建造Rifter需要', 'zh')).toEqual([{ start: 2, end: 8, originals: ['裂谷级'] }]);
  });
});
