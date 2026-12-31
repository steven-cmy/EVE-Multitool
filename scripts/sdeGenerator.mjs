/**
 * 判断 public/sde 是不是由当前这版生成脚本写出来的。
 *
 * 同一个 SDE release 下，生成脚本改了（比如多认一种槽位），旧索引也要重新生成；
 * 所以生成后把脚本内容的哈希记在 public/sde/.generator，不一致就算过期。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 生成脚本、它引用的本地模块和读的 JSON（顺着 import 和 new URL 找，新增的不用在这里登记） */
export function generatorFiles(entry = path.join(here, 'build-sde-index.mjs')) {
  const files = new Set();
  const visit = (file) => {
    if (files.has(file)) {
      return;
    }
    files.add(file);
    const source = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.json')) return;
    for (const [, target] of source.matchAll(/new URL\('(\.[^']+\.json)', import\.meta\.url\)/g)) {
      visit(path.resolve(path.dirname(file), target));
    }
    for (const [, target] of source.matchAll(/^(?:import|export)\b[^;]*?from\s+'(\.[^']+)'/gm)) {
      visit(path.resolve(path.dirname(file), target));
    }
  };
  visit(entry);
  return [...files].sort();
}

export function generatorHash(files = generatorFiles()) {
  const hash = createHash('sha256');
  for (const file of files) {
    // 换行符随系统不同，统一后再算
    hash.update(
      `${path.basename(file)}\n${fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')}\n`,
    );
  }
  return hash.digest('hex');
}

const stampOf = (dir) => path.join(dir, '.generator');

export function generatorOutdated(dir) {
  try {
    return fs.readFileSync(stampOf(dir), 'utf8').trim() !== generatorHash();
  } catch {
    return true;
  }
}

/** `hash` 要在开始生成之前算好：生成期间脚本又变了，下次检查才能发现 */
export function writeGeneratorStamp(dir, hash) {
  fs.writeFileSync(stampOf(dir), `${hash}\n`);
}
