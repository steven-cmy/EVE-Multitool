/**
 * DNA 输入清洗。
 *
 * pyfa 导出的 DNA 常常包在 EVE HTML 链接里，并且实体被转义：
 *   &lt;url=fitting:28665:...::&gt;RDF&lt;/url&gt;
 * 游戏保存过的文字（个人信息、邮件等）里是另一种写法：<a href="fitting:28665:...::">RDF</a>
 * DNA 不记录槽位序号，也没有空槽，导入时每排按出现的先后从第一个槽位排起。
 * 引擎的 `load_dna` 只接受 `fitting:...` 或裸 DNA，所以先解码这四个实体、再去掉链接标签。
 */

const decodeEntities = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');

/** `<url=fitting:DNA>` 或 `<a href="fitting:DNA">` */
export const FITTING_LINK = /<(?:url=|a\s+href=)["']?fitting:([^"'>]+)/i;

export function normalizeDna(input: string): string {
  let text = decodeEntities(input).trim();

  // 名字里可能有空格/中文，只取地址
  const link = FITTING_LINK.exec(text);
  if (link?.[1]) {
    text = link[1].trim();
  }

  // 允许用户直接贴 "fitting:..." 或裸 DNA
  text = text.replace(/^fitting:/i, '').trim();

  if (!text.endsWith('::')) {
    const end = text.indexOf('::');
    if (end >= 0) {
      text = text.slice(0, end + 2);
    }
  }

  return text;
}
