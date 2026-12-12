import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetOrganizationCache, resolveOrganization } from '../organizations';

const esiFetch = vi.fn();
const fetchEntityNames = vi.fn();
vi.mock('../rateLimit', () => ({ esiFetch: (...args: unknown[]) => esiFetch(...args) }));
vi.mock('../names', () => ({ fetchEntityNames: (...args: unknown[]) => fetchEntityNames(...args) }));

const json = (data: unknown, ok = true, status = 200) => ({ ok, status, json: async () => data });

afterEach(() => {
  esiFetch.mockReset();
  fetchEntityNames.mockReset();
  resetOrganizationCache();
});

describe('resolveOrganization', () => {
  it('名称：POST /universe/ids 精确匹配，联盟优先于军团', async () => {
    esiFetch.mockResolvedValue(json({ alliances: [{ id: 5, name: 'Abc' }] }));
    expect(await resolveOrganization(' Abc ')).toEqual({ type: 'allianceID', id: 5, name: 'Abc' });
    const [url, init] = esiFetch.mock.calls[0]!;
    expect(String(url)).toContain('/universe/ids');
    expect(JSON.parse(init.body)).toEqual(['Abc']);
  });

  it('军团；找不到返回 undefined，并且同一输入不会重复请求', async () => {
    esiFetch.mockResolvedValueOnce(json({ corporations: [{ id: 9, name: 'Corp' }] }));
    expect(await resolveOrganization('Corp')).toEqual({ type: 'corporationID', id: 9, name: 'Corp' });
    esiFetch.mockResolvedValueOnce(json({}));
    expect(await resolveOrganization('Nothing')).toBeUndefined();
    expect(await resolveOrganization('nothing')).toBeUndefined();
    expect(esiFetch).toHaveBeenCalledTimes(2);
  });

  it('纯数字和 zKillboard 链接：用 /universe/names 的类别判断', async () => {
    fetchEntityNames.mockResolvedValue([{ id: 77, name: 'Some Alliance', category: 'alliance' }]);
    expect(await resolveOrganization('77')).toEqual({ type: 'allianceID', id: 77, name: 'Some Alliance' });
    expect(await resolveOrganization('https://zkillboard.com/alliance/77/')).toEqual({
      type: 'allianceID',
      id: 77,
      name: 'Some Alliance',
    });
    fetchEntityNames.mockResolvedValue([{ id: 8, name: 'A Character', category: 'character' }]);
    expect(await resolveOrganization('8')).toBeUndefined();
  });

  it('ESI 报错时抛出', async () => {
    esiFetch.mockResolvedValue(json({}, false, 500));
    await expect(resolveOrganization('X')).rejects.toThrow('HTTP 500');
  });
});
