/**
 * 逐行读 SDE 的 .jsonl，只按 \n 分行。
 *
 * 不能用 node:readline：Node 24 起它把 U+2028、U+2029 也当换行，而这两个字符在 JSON 字符串里合法，
 * missions 有 61 条含它们，整条记录会被切断。
 */

/** 逐条给出解析好的记录。解析不了的行跳过，读完后报出数量和第一处的行号 */
export async function* jsonlRecords(body, name, warn = console.warn) {
  let bad = 0;
  let firstBad = 0;
  let lineNumber = 0;
  const parse = (line) => {
    lineNumber++;
    const text = line.trim();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      bad++;
      firstBad ||= lineNumber;
      return undefined;
    }
  };
  // 一条记录可能跨好几块，一个汉字也可能被切在两块里，所以用流式解码
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      const record = parse(line);
      if (record !== undefined) yield record;
    }
  }
  const last = parse(rest + decoder.decode());
  if (last !== undefined) yield last;
  if (bad > 0) {
    warn(`[sde:index] ${name}: skipped ${bad} malformed lines, first at line ${firstBad}`);
  }
}

/** 逐条交给 onRecord。单条处理出错不影响整体，但要报出数量和第一处的原因 */
export async function eachRecord(body, name, onRecord, warn = console.warn) {
  let failed = 0;
  let firstError;
  for await (const record of jsonlRecords(body, name, warn)) {
    try {
      onRecord(record);
    } catch (error) {
      failed++;
      firstError ??= error;
    }
  }
  if (failed > 0) {
    warn(`[sde:index] ${name}: failed to process ${failed} records, first error: ${firstError}`);
  }
}
