import { describe, expect, it } from 'vitest';
import { markupRuns } from '../markup';

const brief = (markup: string) =>
  markupRuns(markup).map((run) =>
    [run.text, run.color && 'c', run.size, run.bold && 'b', run.italic && 'i', run.underline && 'u']
      .filter(Boolean)
      .join('|'),
  );

describe('总览标记文本', () => {
  it('标签交叉时各记各的', () => {
    expect(brief('<b><color=0xFFff0000>a</b>b</color>c')).toEqual(['a|c|b', 'b|c', 'c']);
  });
  it('没关的标签一直管到最后，多余的闭标签忽略', () => {
    expect(brief('</color>a<fontsize=12><i>b\nc')).toEqual(['a', 'b\nc|12|i']);
  });
  it('关掉内层颜色后回到外层颜色', () => {
    const runs = markupRuns('<color=red>a<color=green>b</color>c</color>d');
    expect(runs.map((run) => run.color)).toEqual(['red', 'green', 'red', undefined]);
  });
  it('认 <br>、<font> 和转义字符', () => {
    expect(brief('a<br>&lt;<font size=14 color=red>b</font>c')).toEqual([
      'a',
      '\n',
      '<',
      'b|c|14',
      'c',
    ]);
  });
});
