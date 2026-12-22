/**
 * 客户端配置文件夹里的 prefs.ini。总览导出文件不含这个选项，它只在 prefs.ini 里：
 * 写了 `bracketsAlwaysShowShipText=1`，舰船 bracket 旁的文字就一直显示，不用指向或选中。
 *
 * 文件里可能有非 ASCII 字节，编码也不固定，所以逐字节转成字符处理，除了这一行什么都不动。
 */
export const SHIP_TEXT_KEY = 'bracketsAlwaysShowShipText';
export const SHIP_TEXT_LINE = `${SHIP_TEXT_KEY}=1`;

const LINE = new RegExp(
  `^[ \\t]*${SHIP_TEXT_KEY}[ \\t]*=[ \\t]*([^\\r\\n]*?)[ \\t]*(\\r\\n|\\n|$)`,
  'gim',
);

export const bytesToText = (bytes: Uint8Array): string => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};
export const textToBytes = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text, (char) => char.charCodeAt(0));

/** 客户端每次都会写进去的几项，用来认出选错的文件 */
export const looksLikePrefs = (text: string): boolean =>
  /^(clusterMode|eulaagreed|machoNet\.\w+)[ \t]*=/im.test(text);

export function readShipText(text: string): boolean {
  const all = [...text.matchAll(LINE)];
  const last = all[all.length - 1];
  return last !== undefined && last[1] !== '' && last[1] !== '0';
}

/** 打开：改成 1 或在末尾加一行；关闭：去掉这一行。其余内容和换行符不变 */
export function writeShipText(text: string, on: boolean): string {
  if (readShipText(text) === on) return text;
  if (!on) return text.replace(LINE, '');
  if (text.search(LINE) >= 0)
    return text.replace(LINE, (_, _value, eol: string) => `${SHIP_TEXT_LINE}${eol}`);
  const eol = text.includes('\r\n') || !text.includes('\n') ? '\r\n' : '\n';
  const gap = text === '' || text.endsWith('\n') ? '' : eol;
  return `${text}${gap}${SHIP_TEXT_LINE}${eol}`;
}

/** 配置名会拼进命令里：去掉通配符、引号、路径分隔符等有特殊含义的字符 */
export const cleanProfileName = (name: string): string =>
  name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Default';

/**
 * 在 PowerShell 里直接改 prefs.ini 的一行命令（浏览器不允许网页写 AppData）。
 * 游戏开着时不改（退出时客户端会重写这个文件）；改之前留一份 prefs.ini.bak；按字节处理，其余内容不变。
 */
export function shipTextCommand(on: boolean, profileName: string): string {
  const folder = `settings_${cleanProfileName(profileName)}`;
  const steps = [
    `$f = Get-ChildItem "$env:LOCALAPPDATA\\CCP\\EVE\\*_tq_tranquility\\${folder}\\prefs.ini" -ErrorAction SilentlyContinue`,
    `if (Get-Process exefile -ErrorAction SilentlyContinue) { 'Close EVE first, then run this again.' }`,
    `elseif (-not $f) { 'prefs.ini not found in ${folder}.' }`,
    `else { $e = [Text.Encoding]::GetEncoding(28591)`,
    `foreach ($p in $f.FullName) { Copy-Item -LiteralPath $p "$p.bak" -Force -ErrorAction Stop`,
    `$t = [regex]::Replace($e.GetString([IO.File]::ReadAllBytes($p)), '(?im)^[ \\t]*${SHIP_TEXT_KEY}[ \\t]*=[^\\r\\n]*(\\r\\n|\\n|\\z)', '')`,
    ...(on
      ? [
          `if ($t -and -not $t.EndsWith([string][char]10)) { $t += [string][char]13 + [char]10 }`,
          `$t += '${SHIP_TEXT_LINE}' + [char]13 + [char]10`,
        ]
      : []),
    `[IO.File]::WriteAllBytes($p, $e.GetBytes($t)); "Done: $p" } }`,
  ];
  const [find, running, missing, ...rest] = steps;
  return `& { ${find}; ${running} ${missing} ${rest.join('; ')} }`;
}
