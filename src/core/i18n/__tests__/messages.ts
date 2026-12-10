import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const srcDir = join(process.cwd(), 'src');
const coreDir = join(srcDir, 'core/i18n');
const modulesDir = join(srcDir, 'modules');

/** 某种语言的全部分片文件：核心文案 + 各模块的 i18n 目录 */
export const partFiles = (locale: string): string[] => {
  const files = [join(coreDir, `${locale}.json`)];
  for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(modulesDir, entry.name, 'i18n', `${locale}.json`);
    if (existsSync(file)) files.push(file);
  }
  return files;
};

/** 所有语言（按核心文案目录里的文件得出） */
export const allLocales = (): string[] =>
  readdirSync(coreDir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replace('.json', ''))
    .sort();

/** 把一种语言的所有分片合并成完整文案 */
export const loadMessages = (locale: string): Record<string, unknown> =>
  Object.assign({}, ...partFiles(locale).map((file) => JSON.parse(readFileSync(file, 'utf8'))));
