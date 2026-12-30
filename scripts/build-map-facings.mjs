#!/usr/bin/env node
/**
 * 更新 src/modules/map/data/facings.json：游戏里单独摆过朝向的空间站和星门。
 *
 * 为什么需要：SDE 没有朝向，只在客户端里。全部空间站里只有几十座写了，别的都是默认的朝向；
 * 星门没有写的正对目的地。这些很少变，读一次要下载约 46 MB，所以不放进每天的索引生成。
 *
 * 用法：node scripts/build-map-facings.mjs（需要联网，手动运行；构建和 CI 不会运行它）。
 * 游戏新增了空间站、地图上朝向不对时再运行一次。文件结构变了会报错，不写文件，旧的照常能用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { openClient, parseFacings, STATIONS } from './clientMap.mjs';

const OUT_FILE = path.join(process.cwd(), 'src/modules/map/data/facings.json');

const { build } = await (await fetch('https://binaries.eveonline.com/eveclient_TQ.json')).json();
const client = await openClient(build);
const facings = parseFacings(await client.read(STATIONS.path));
if (facings.size < 50) throw new Error(`only ${facings.size} facings`);
const lines = [...facings]
  .sort((a, b) => a[0] - b[0])
  // 单精度转过来的有一长串，留三位
  .map(([id, turn]) => `    "${id}": [${turn.map((v) => Number(v.toFixed(3))).join(', ')}]`);
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(
  OUT_FILE,
  `{\n  "client": ${build},\n  "facings": {\n${lines.join(',\n')}\n  }\n}\n`,
);
console.log(`wrote ${OUT_FILE}: ${lines.length} facings (client ${build})`);
