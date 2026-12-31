/**
 * 公开 ESI 有时把整段介绍包成 Python 2 的字符串字面量（`u'...'`）；拆开并还原里面的转义。
 * 不是这种写法的原样返回。
 */
export function unwrapPython(raw: string): string {
  const match = /^\s*[uU](['"])([\s\S]*)\1\s*$/.exec(raw);
  if (!match) return raw;
  return match[2]!.replace(
    /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\s\S])/g,
    (whole, code: string) => {
      if (code.length > 1) {
        const point = parseInt(code.slice(1), 16);
        return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
      }
      if (code === 'n') return '\n';
      if (code === 'r') return '';
      if (code === 't') return '\t';
      return code;
    },
  );
}
