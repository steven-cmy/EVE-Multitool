/**
 * 客户端资源从哪里下载。主线程和解码用的 Worker 都从这里取。
 *
 * 文件按内容哈希命名，和 CCP 资源服务器上的路径一样，所以换下载地址只改 `FILES`。目前经开发服务器转发：
 * 浏览器的请求会带 priority 头，CCP 的服务器这时不返回跨域许可，直接写 https://resources.eveonline.com 读不到。
 */
export const API = '/__model';
const FILES = `${API}/raw`;
const FOLDERS = `${API}/folder`;

/** 一个目录里的文件：文件名 → [下载路径, 压缩后多少字节] */
type Folder = Map<string, [file: string, packed: number]>;

export interface Source {
  has: (name: string) => Promise<boolean>;
  /** 没有这个资源时是 undefined */
  read: (name: string, signal?: AbortSignal) => Promise<Uint8Array | undefined>;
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

/** 清单很大，按目录分开，用到哪个目录才读哪个 */
export function createSource(get: typeof request = request): Source {
  const folders = new Map<string, Promise<Folder>>();

  const folderOf = (path: string): Promise<Folder> => {
    let job = folders.get(path);
    if (!job) {
      job = get(`${FOLDERS}?path=${encodeURIComponent(path)}`).then(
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

  return {
    has: async (name) => (await find(name)) !== undefined,
    async read(name, signal) {
      const entry = await find(name);
      if (!entry) return undefined;
      return new Uint8Array(await (await get(`${FILES}/${entry[0]}`, signal)).arrayBuffer());
    },
    async size(names) {
      const entries = await Promise.all(names.map(find));
      const packed = new Map(entries.filter((entry) => entry !== undefined));
      return [...packed.values()].reduce((sum, bytes) => sum + bytes, 0);
    },
  };
}
