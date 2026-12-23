import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { OverviewError, parseProfile, serializeProfile, type OverviewErrorCode } from '../profile';

/** 按客户端导出的写法编的小样本，内容是通用的 */
const SAMPLE = `backgroundOrder:
- 13
- 11
backgroundStates:
- 13
columnOrder:
- ICON
- NAME
flagOrder:
- 13
- 11
flagStates:
- 11
- 13
futureSection:
- - something
  - 1
overviewColumns:
- NAME
presets:
- - Fleet <color=0xFF00ff00>A</color>
  - - - alwaysShownStates
      - []
    - - filteredStates
      - - 11
    - - groups
      - - 25
        - 26
    - - newField
      - 7
- - 'yes'
  - - - alwaysShownStates
      - - 13
    - - filteredStates
      - []
    - - groups
      - - 10
shipLabelOrder:
- ship type
- null
- linebreak
- pilot name
shipLabels:
- - null
  - - - post
      - ''
    - - pre
      - '['
    - - state
      - 0
    - - type
      - null
- - linebreak
  - - - post
      - null
    - - pre
      - null
    - - state
      - null
    - - type
      - linebreak
- - pilot name
  - - - color
      - - 1.0
        - 0.5
        - 0.0
    - - fontsize
      - 11
    - - post
      - '</b>

        '
    - - pre
      - <b>
    - - state
      - 1
    - - type
      - pilot name
stateBlinks:
- - flag_13
  - true
stateColorsNameList:
- - background_13
  - red
tabSetup:
- - 0
  - - - bracket
      - _BracketFilterShowAll
    - - color
      - - 1.0
        - 0.25
        - 0.0
    - - name
      - 'No'
    - - overview
      - 'yes'
    - - showAll
      - true
- - 1
  - - - bracket
      - DefaultPreset_1
    - - color
      - null
    - - name
      - B
    - - overview
      - 'yes'
    - - tabColumnOrder
      - - NAME
        - ICON
    - - tabColumns
      - - NAME
userSettings:
- - targetCrosshair
  - false
`;

const yaml11 = (text: string) => parse(text, { version: '1.1' }) as unknown;
const codeOf = (text: string): OverviewErrorCode | undefined => {
  try {
    parseProfile(text);
  } catch (error) {
    if (error instanceof OverviewError) return error.code;
    throw error;
  }
  return undefined;
};

describe('总览 YAML 读写', () => {
  it('读入再写出，数据完全不变，不认识的字段也保留', () => {
    expect(yaml11(serializeProfile(parseProfile(SAMPLE)))).toEqual(yaml11(SAMPLE));
  });

  it('Windows 换行和 BOM 不影响读取', () => {
    const text = `\uFEFF${SAMPLE.replace(/\n/g, '\r\n')}`;
    expect(yaml11(serializeProfile(parseProfile(text)))).toEqual(yaml11(SAMPLE));
  });

  it('在 YAML 1.1 里会变成布尔值的名字加了引号，颜色写成小数，没有锚点', () => {
    const profile = parseProfile(SAMPLE);
    profile.tabs[0]!.columns = profile.columns;
    profile.tabs[0]!.columnOrder = profile.columns;
    const text = serializeProfile(profile);
    expect(text).toMatch(/- ["']yes["']/);
    expect(text).toMatch(/- ["']No["']/);
    expect(text).toMatch(/- - 1\.0\n\s+- 0\.25\n\s+- 0\.0\n/);
    expect(text).not.toMatch(/[&*]a1/);
    expect(text).not.toContain('%YAML');
  });

  it('只改动过的舰船文字字段会写进去', () => {
    const profile = parseProfile(SAMPLE);
    const label = profile.shipLabels.find((item) => item.type === 'pilot name')!;
    label.shown = false;
    const before = yaml11(SAMPLE) as { shipLabels: [string, [string, unknown][]][] };
    const after = yaml11(serializeProfile(profile)) as typeof before;
    const body = (data: typeof before) =>
      Object.fromEntries(data.shipLabels.find(([key]) => key === 'pilot name')![1]);
    expect(body(after)).toEqual({ ...body(before), state: 0 });
  });

  it('文件里没有的部分，导出时也不写', () => {
    const text = serializeProfile(parseProfile('presets:\n- - A\n  - - - groups\n      - - 25\n'));
    expect(Object.keys(yaml11(text) as object)).toEqual(['presets']);
  });

  it('不是总览文件时给出原因', () => {
    expect(codeOf('a: [')).toBe('syntax');
    expect(codeOf('hello')).toBe('notOverview');
    expect(codeOf('name: x')).toBe('notOverview');
    expect(codeOf('presets: 5')).toBe('section');
    expect(codeOf('flagOrder:\n- red')).toBe('section');
  });
});
