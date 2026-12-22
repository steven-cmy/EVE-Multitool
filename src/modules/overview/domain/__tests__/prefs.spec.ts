import { describe, expect, it } from 'vitest';
import {
  bytesToText,
  cleanProfileName,
  looksLikePrefs,
  readShipText,
  SHIP_TEXT_LINE,
  shipTextCommand,
  textToBytes,
  writeShipText,
} from '../prefs';

const PREFS = 'clusterMode=LIVE\r\neulaagreed=1\r\nport=26000\r\n';

describe('prefs.ini 的舰船文字选项', () => {
  it('打开时在末尾加一行，关闭后和原来一字不差', () => {
    const on = writeShipText(PREFS, true);
    expect(on).toBe(`${PREFS}${SHIP_TEXT_LINE}\r\n`);
    expect(readShipText(on)).toBe(true);
    expect(writeShipText(on, false)).toBe(PREFS);
  });

  it('已有这一行时原地改，位置不变', () => {
    const off = `bracketsAlwaysShowShipText=0\r\n${PREFS}`;
    expect(readShipText(off)).toBe(false);
    expect(writeShipText(off, true)).toBe(`${SHIP_TEXT_LINE}\r\n${PREFS}`);
    expect(writeShipText(off, false)).toBe(off);
  });

  it('末尾没有换行、用 LF 的文件也不会把两行连在一起', () => {
    expect(writeShipText('debug=0\nport=1', true)).toBe(`debug=0\nport=1\n${SHIP_TEXT_LINE}\n`);
    expect(writeShipText(`port=1\n${SHIP_TEXT_LINE}`, false)).toBe('port=1\n');
  });

  it('非 ASCII 字节原样保留', () => {
    const bytes = Uint8Array.from([
      ...textToBytes(PREFS),
      0x61,
      0x3d,
      0x80,
      0xff,
      0xe4,
      0x0d,
      0x0a,
    ]);
    const back = textToBytes(writeShipText(writeShipText(bytesToText(bytes), true), false));
    expect([...back]).toEqual([...bytes]);
  });

  it('命令只有一行，配置名里的特殊字符不会混进去', () => {
    expect(shipTextCommand(true, '')).toContain('\\settings_Default\\prefs.ini');
    expect(shipTextCommand(true, '')).toContain(`'${SHIP_TEXT_LINE}'`);
    expect(shipTextCommand(false, '')).not.toContain(SHIP_TEXT_LINE);
    expect(shipTextCommand(true, 'a')).not.toMatch(/[\r\n]/);
    expect(cleanProfileName(`a"; rm $x '*[1]\\..\\主号`)).toBe('a rm x 1..主号');
  });

  it('认得出选错的文件', () => {
    expect(looksLikePrefs(PREFS)).toBe(true);
    expect(looksLikePrefs('[core]\nname=x')).toBe(false);
  });
});
