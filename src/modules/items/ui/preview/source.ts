/**
 * 客户端资源从哪里下载。主线程和解码用的 Worker 都从这里取，地址见 core/backend/models.ts。
 *
 * 文件按内容哈希命名，和 CCP 资源服务器上的一样，只在后面加了 `.bin`（Cloudflare 按扩展名决定缓存哪些文件）。
 * 不能直接读 https://resources.eveonline.com：浏览器的请求会带 priority 头，那边这时不返回跨域许可。
 */

import { receive, type Report } from './downloads';

/** 一个目录里的文件：文件名 → [下载路径, 压缩后多少字节] */
type Folder = Map<string, [file: string, packed: number]>;

export interface Source {
  has: (name: string) => Promise<boolean>;
  /**
   * 没有这个资源时是 undefined
   * @param max 贴图只要不超过这么大的几级，256、512、1024 或 2048；小图多下载得快
   */
  read: (name: string, signal?: AbortSignal, max?: number) => Promise<Uint8Array | undefined>;
  /** 从哪个地址下载；没有这个资源时是 undefined */
  urlOf: (name: string, max?: number) => Promise<string | undefined>;
  /** 一个目录里的全部文件，完整路径 */
  list: (folder: string) => Promise<string[]>;
  /** 这些文件一共要下载多少字节 */
  size: (names: string[]) => Promise<number>;
}

export const request = async (url: string, signal?: AbortSignal): Promise<Response> => {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error((await response.text()).slice(0, 200) || `HTTP ${response.status}`);
  }
  return response;
};

/**
 * 清单很大，按目录分开，用到哪个目录才读哪个
 * @param base 转发接口的地址
 * @param report 每个文件下载到哪里了
 */
export function createSource(
  base: () => string,
  get: typeof request = request,
  report: Report = () => {},
): Source {
  const folders = new Map<string, Promise<Folder>>();

  const folderOf = (path: string): Promise<Folder> => {
    let job = folders.get(path);
    if (!job) {
      job = get(`${base()}/folder?path=${encodeURIComponent(path)}`).then(
        async (response) => new Map(Object.entries(await response.json())) as Folder,
      );
      // 失败的不留，下次重试
      job.catch(() => folders.delete(path));
      folders.set(path, job);
    }
    return job;
  };

  const find = async (name: string) => {
    const path = name.toLowerCase();
    const cut = path.lastIndexOf('/');
    return (await folderOf(path.slice(0, cut))).get(path.slice(cut + 1));
  };

  const addressOf = (file: string, max?: number) =>
    `${base()}/files/${file}.bin${max ? `?max=${max}` : ''}`;

  return {
    has: async (name) => (await find(name)) !== undefined,
    async urlOf(name, max) {
      const entry = await find(name);
      return entry && addressOf(entry[0], max);
    },
    async read(name, signal, max) {
      const entry = await find(name);
      if (!entry) return undefined;
      const path = name.toLowerCase();
      const file = { id: `${path}?${max ?? ''}`, name: path, packed: entry[1] };
      report({ ...file, state: 'start', part: 0 });
      try {
        const body = await receive(await get(addressOf(entry[0], max), signal), file, report);
        report({ ...file, state: 'done', part: 1 });
        return body;
      } catch (error) {
        report({ ...file, state: 'failed', part: 0 });
        throw error;
      }
    },
    async list(folder) {
      const path = folder.toLowerCase();
      return [...(await folderOf(path)).keys()].map((name) => `${path}/${name}`);
    },
    async size(names) {
      const entries = await Promise.all(names.map(find));
      const packed = new Map(entries.filter((entry) => entry !== undefined));
      return [...packed.values()].reduce((sum, bytes) => sum + bytes, 0);
    },
  };
}
