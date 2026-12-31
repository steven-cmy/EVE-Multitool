import { afterEach, describe, expect, it, vi } from 'vitest';

const respond = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, ...init });

const freshModule = async () => {
  vi.resetModules();
  return import('../relations');
};

describe('type-flags 加载', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('文件缺失时开发服务器返回 HTML：给出明确的错误而不是 JSON.parse 异常', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond('<!doctype html><html></html>')));
    const { loadTypeFlags, SdeIndexError } = await freshModule();
    await expect(loadTypeFlags()).rejects.toBeInstanceOf(SdeIndexError);
    await expect(loadTypeFlags()).rejects.toThrow(/type-flags\.json.*sde:index/);
  });

  it('404 同样报错；失败不缓存，重试成功后可用', async () => {
    const good = JSON.stringify({
      release: 'x',
      manufacturing: [587],
      reaction: [],
      usedBy: [34],
      usedWith: [],
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond('Not found', { status: 404 }))
      .mockResolvedValueOnce(respond(good));
    vi.stubGlobal('fetch', fetchMock);
    const { getTypeTabFlags } = await freshModule();
    await expect(getTypeTabFlags(587)).rejects.toThrow(/HTTP 404/);
    await expect(getTypeTabFlags(587)).resolves.toEqual({
      manufacturing: true,
      reaction: false,
      usedBy: false,
      usedWith: false,
      refinedFrom: false,
      refinesInto: false,
      npcTraded: false,
      missionReward: false,
      dungeonDrop: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
