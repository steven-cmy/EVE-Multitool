/**
 * 从 CCP 资源服务器取客户端资源，存在本机，同一个文件只下载一次。
 *
 * 清单按游戏版本号存放，资源文件按内容哈希存放，所以游戏更新后不会读到旧文件。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const base = (value, fallback) => (value || fallback).replace(/\/+$/, '');
// 两个地址主要给测试用（指向假服务器）
const BINARIES = base(process.env.EVE_BINARIES_BASE, 'https://binaries.eveonline.com');
const RESOURCES = base(process.env.EVE_RESOURCES_BASE, 'https://resources.eveonline.com');
const AGENT = 'EVE-Multitool model preview (local development)';
/** 每隔多久查一次游戏版本 */
const BUILD_CHECK_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 60_000;

/** 清单里的下载路径 */
const FILE_NAME = /^[0-9a-f]{2}\/[0-9a-z_]+$/i;

/** 解析资源清单：`res:/路径,<下载路径>,md5,大小,压缩后大小`。路径不分大小写 */
export function parseResourceIndex(text) {
  const index = new Map();
  for (const line of text.split('\n')) {
    const [name, file, , size, packed] = line.trim().split(',');
    // 下载路径要拼进网址和本机目录，只认“两位目录/哈希名”
    if (name && FILE_NAME.test(file ?? '')) {
      index.set(name.toLowerCase(), { file, size: Number(size) || 0, packed: Number(packed) || 0 });
    }
  }
  return index;
}

/** 清单按目录分开：目录 → { 文件名: [下载路径, 压缩后多少字节] } */
export function byFolder(index) {
  const folders = new Map();
  for (const [name, { file, packed }] of index) {
    const cut = name.lastIndexOf('/');
    const folder = name.slice(0, cut);
    if (!folders.has(folder)) folders.set(folder, {});
    folders.get(folder)[name.slice(cut + 1)] = [file, packed];
  }
  return folders;
}

export async function download(url, agent = AGENT) {
  const response = await fetch(url, {
    headers: { 'User-Agent': agent },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function store(file, body) {
  await mkdir(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
  await writeFile(part, body);
  await rename(part, file);
}

const readIfExists = (file) => readFile(file).catch(() => undefined);

/**
 * @param shared 几个线程共用一个缓存目录时，由主线程给：`build` 是游戏版本，`fetchTo` 让主线程下载一个文件，
 * 存好了再返回
 * @param agent 请求里写的程序名
 */
export function createResources(cacheDir, shared, agent) {
  const get = (url) => download(url, agent);
  const buildFile = path.join(cacheDir, 'build.txt');
  let index;
  const pending = new Map();

  /** 当前游戏版本；查不到时用上次的 */
  async function currentBuild() {
    const known = (await readIfExists(buildFile))?.toString().trim();
    const age = known ? Date.now() - (await stat(buildFile)).mtimeMs : Infinity;
    if (known && age < BUILD_CHECK_MS) {
      return known;
    }
    try {
      const { build } = JSON.parse((await get(`${BINARIES}/eveclient_TQ.json`)).toString());
      if (!/^\d+$/.test(String(build))) {
        throw new Error('unexpected build number');
      }
      await store(buildFile, String(build));
      return String(build);
    } catch (error) {
      if (known) {
        return known;
      }
      throw error;
    }
  }

  async function loadIndex() {
    const build = shared?.build ?? (await currentBuild());
    const file = path.join(cacheDir, `resfileindex-${build}.txt`);
    const cached = await readIfExists(file);
    if (cached) {
      return parseResourceIndex(cached.toString());
    }
    const manifest = (await get(`${BINARIES}/eveonline_${build}.txt`)).toString();
    const entry = manifest.split('\n').find((line) => line.startsWith('app:/resfileindex.txt,'));
    if (!entry) {
      throw new Error('resfileindex.txt is not in the client manifest');
    }
    const body = await get(`${BINARIES}/${entry.split(',')[1]}`);
    const text = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body;
    await store(file, text);
    return parseResourceIndex(text.toString());
  }

  const getIndex = () =>
    (index ??= loadIndex().catch((error) => {
      index = undefined;
      throw error;
    }));

  /** 按下载路径取一个文件 */
  async function fetchFile(name) {
    const file = path.join(cacheDir, 'files', name);
    const cached = await readIfExists(file);
    if (cached) return cached;
    // 同时要同一个文件时只下载一次
    let job = pending.get(name);
    if (!job) {
      const load = async () => {
        if (shared) {
          await shared.fetchTo(name);
          return readFile(file);
        }
        const body = await get(`${RESOURCES}/${name}`);
        await store(file, body);
        return body;
      };
      job = load().finally(() => pending.delete(name));
      pending.set(name, job);
    }
    return job;
  }

  let folders;
  const getFolders = async () => (folders ??= byFolder(await getIndex()));

  return {
    /** 当前游戏版本 */
    build: currentBuild,
    /** 一个目录里的文件；没有这个目录时是空的 */
    async folder(name) {
      return (await getFolders()).get(name.toLowerCase()) ?? {};
    },
    /** 按下载路径取一个文件；不像下载路径的返回 undefined */
    raw: async (name) => (FILE_NAME.test(name) ? fetchFile(name) : undefined),
    /** 清单里的一条：下载路径、大小、压缩后大小；没有的是 undefined */
    async entry(name) {
      return (await getIndex()).get(name.toLowerCase());
    },
    /** 清单里有没有这个文件 */
    async has(name) {
      return (await getIndex()).has(name.toLowerCase());
    },
    /** 下载这些文件一共要多少字节（传输时是压缩的） */
    async size(names) {
      const known = await getIndex();
      const files = new Map(
        names.map((name) => known.get(name.toLowerCase())).map((entry) => [entry?.file, entry]),
      );
      return [...files.values()].reduce((sum, entry) => sum + (entry?.packed ?? 0), 0);
    },
    /** 解压后多少字节；清单里没有的是 0 */
    async bytes(name) {
      return (await getIndex()).get(name.toLowerCase())?.size ?? 0;
    },
    /** 清单里的全部路径，小写 */
    async list() {
      return [...(await getIndex()).keys()];
    },
    /** 读一个资源文件；清单里没有的返回 undefined */
    async read(name) {
      const entry = (await getIndex()).get(name.toLowerCase());
      if (!entry) {
        return undefined;
      }
      return fetchFile(entry.file);
    },
  };
}
