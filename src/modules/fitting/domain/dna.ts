/**
 * DNA 输入清洗。
 *
 * pyfa 导出的 DNA 常常包在 EVE HTML 链接里，并且实体被转义：
 *   &lt;url=fitting:28665:...::&gt;RDF&lt;/url&gt;
 * DNA 不记录槽位序号，也没有空槽，导入时每排按出现的先后从第一个槽位排起。
 * 引擎的 `load_dna` 只接受 `fitting:...` 或裸 DNA，所以先解码这四个实体、再去掉 <url> 包装。
 */

const decodeEntities = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');

export function normalizeDna(input: string): string {
  let text = decodeEntities(input).trim();

  // <url=fitting:DNA>Name</url>（名字里可能有空格/中文）
  const urlMatch = /<url=fitting:([^>]+)>/i.exec(text);
  if (urlMatch?.[1]) {
    text = urlMatch[1].trim();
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
