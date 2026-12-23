#!/usr/bin/env node
/**
 * 把 @eveshipfit/sde 的 sde.dat（和 names.dat.gz）复制到 public/esf/，并生成 gzip 版本。
 *
 * 为什么要 gzip：GitHub Pages 只对 JSON/JS/CSS/HTML 这类文本资源做 gzip，`.dat`
 * （application/octet-stream）会被原样传输 10.3MB。浏览器端用 DecompressionStream 解压
 * 我们预先生成的 `.gz`，传输量降到约 2.4MB。
 *
 * 用法：npm run esf:data（predev / prebuild / prebuild-only 会自动调用）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const source = path.join(root, 'node_modules', '@eveshipfit', 'sde', 'dist', 'sde.dat');
const outDir = path.join(root, 'public', 'esf');
const outFile = path.join(outDir, 'sde.dat');
const gzFile = path.join(outDir, 'sde.dat.gz');
const versionFile = path.join(outDir, 'version.json');

if (!fs.existsSync(source)) {
  console.error(`[esf:data] missing ${source}, run npm install first`);
  process.exit(1);
}

const pkg = JSON.parse(
  fs.readFileSync(path.join(root, 'node_modules', '@eveshipfit', 'sde', 'package.json'), 'utf8'),
);

fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(source, outFile);

const raw = fs.readFileSync(source);
const gz = zlib.gzipSync(raw, { level: 9 });
fs.writeFileSync(gzFile, gz);

// 各语言物品名：只在导入非英文 EFT 时下载
const names = fs.readFileSync(path.join(path.dirname(source), 'names.dat'));
fs.writeFileSync(path.join(outDir, 'names.dat.gz'), zlib.gzipSync(names, { level: 9 }));

fs.writeFileSync(
  versionFile,
  JSON.stringify(
    {
      sde: pkg.version,
      builtAt: new Date().toISOString(),
      rawBytes: raw.byteLength,
      gzipBytes: gz.byteLength,
    },
    null,
    2,
  ),
);

const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2);
console.log(
  `[esf:data] sde ${pkg.version}: ${mb(raw.byteLength)} MB raw, ${mb(gz.byteLength)} MB gzipped`,
);
