import type { EntityRef } from './api';

export type PasteTarget = { entity: EntityRef } | { query: string };

const ZKILL = /^https?:\/\/(?:www\.)?zkillboard\.com\/(character|corporation|alliance)\/(\d+)\/?/i;

/** 剪贴板内容：zKill 的角色/军团/联盟链接直接定位；单行名字或 ID 交给查询 */
export function parsePasteInput(text: string): PasteTarget | undefined {
  const value = text.trim();
  const link = ZKILL.exec(value);
  if (link) {
    return { entity: { kind: link[1]!.toLowerCase() as EntityRef['kind'], id: Number(link[2]) } };
  }
  // EVE 名字最长 37 个字符；多行或链接一类的内容不当作名字
  if (!value || value.length > 100 || /[\r\n\t<>]|:\/\//.test(value)) {
    return undefined;
  }
  return { query: value };
}
