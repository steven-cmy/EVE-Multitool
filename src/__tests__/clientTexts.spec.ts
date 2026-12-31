// @vitest-environment node
import { expect, it } from 'vitest';
import { readLocalized, readTexts } from '../../scripts/clientTexts.mjs';

/** 照客户端的写法：语言、大字典、每条是 (文字, 变量说明…) */
const pickle = (...rows: string[]) =>
  Buffer.from(`(S'en-us'\np1\n(dp2\n${rows.map((row) => `${row}s`).join('')}tp9\n.`, 'latin1');

it('读出要的编号，两种写法的转义都解开；后面的小字典不会混进来', () => {
  const data = pickle(
    'I1\n(Vcaf\\u00e9 \\U0001f600 \\n\np3\nNNtp4\n',
    "I2\n(S'it\\'s\\r\\n\\xe4\\xb8\\xad'\np5\n(dp6\nI3\nS'inner'\nsNtp7\n",
    'I4\n(g3\nNNtp8\n',
  );
  expect(readTexts(data, new Set([1, 2, 3, 4]))).toEqual(
    new Map([
      [1, 'café 😀 \\n'],
      [2, "it's\r\n中"],
      [4, 'café 😀 \\n'],
    ]),
  );
  expect(readTexts(data, new Set([5])).size).toBe(0);
});

it('格式变了就抛错，不猜', async () => {
  expect(() => readTexts(Buffer.from('\x80\x02}'), new Set([1]))).toThrow('unexpected pickle');
  expect(() => readTexts(Buffer.from("(S'en"), new Set([1]))).toThrow('middle of a line');
  const client = { read: async () => pickle('I1\n(Va\np3\nNNtp4\n') };
  await expect(readLocalized(client, new Set([9]))).rejects.toThrow('no texts');
  const texts = await readLocalized(client, new Set([1]));
  expect(Object.keys(texts.get(1)!)).toEqual(['en', 'de', 'es', 'fr', 'ja', 'ko', 'ru', 'zh']);
});
