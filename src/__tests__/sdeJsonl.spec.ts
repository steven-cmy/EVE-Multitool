// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eachRecord, jsonlRecords } from '../../scripts/jsonl.mjs';

/** 按给定大小切成块，模拟网络上一段一段到 */
async function* chunks(text: string, size: number) {
  const bytes = new TextEncoder().encode(text);
  for (let at = 0; at < bytes.length; at += size) {
    yield bytes.subarray(at, at + size);
  }
}
const read = async (text: string, size = 1024) => {
  const warnings: string[] = [];
  const records: unknown[] = [];
  for await (const record of jsonlRecords(chunks(text, size), 't.jsonl', (m) => warnings.push(m))) {
    records.push(record);
  }
  return { records, warnings };
};

describe('逐行读 SDE 的 jsonl', () => {
  // JSON.stringify 不转义 U+2028、U+2029，和 SDE 的原文件一样
  const rows = [
    { id: 1, text: '第一段\u2028第二段\u2029第三段\u0085' },
    { id: 2, text: '后一条' },
  ];
  const text = rows.map((row) => JSON.stringify(row)).join('\n') + '\n';

  it('U+2028、U+2029 不算换行，记录是完整的', async () => {
    expect(text).toContain('\u2028');
    expect(await read(text)).toEqual({ records: rows, warnings: [] });
  });

  it('汉字和行被切在两块里也一样', async () => {
    for (const size of [1, 2, 3, 7]) {
      expect((await read(text, size)).records).toEqual(rows);
    }
  });

  it('接受 \\r\\n、空行和没有换行符的最后一行', async () => {
    expect(await read('{"id":1}\r\n\r\n{"id":2}')).toEqual({
      records: [{ id: 1 }, { id: 2 }],
      warnings: [],
    });
  });

  it('坏行跳过，并报出数量和第一处的行号', async () => {
    const { records, warnings } = await read('{"id":1}\n{"id":\n{"id":3}\nx');
    expect(records).toEqual([{ id: 1 }, { id: 3 }]);
    expect(warnings).toEqual(['[sde:index] t.jsonl: skipped 2 malformed lines, first at line 2']);
  });

  it('处理某条记录出错时继续，并报出数量和原因', async () => {
    const seen: unknown[] = [];
    const warnings: string[] = [];
    await eachRecord(
      chunks('1\n2\n3\n', 2),
      't.jsonl',
      (record) => {
        if (record === 2) throw new Error('boom');
        seen.push(record);
      },
      (message) => warnings.push(message),
    );
    expect(seen).toEqual([1, 3]);
    expect(warnings).toEqual([
      '[sde:index] t.jsonl: failed to process 1 records, first error: Error: boom',
    ]);
  });

  it('scripts 里不用 node:readline', () => {
    const dir = new URL('../../scripts/', import.meta.url);
    const users = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.mjs'))
      .filter((name) => /from 'node:readline/.test(readFileSync(new URL(name, dir), 'utf8')));
    expect(users).toEqual([]);
  });
});
