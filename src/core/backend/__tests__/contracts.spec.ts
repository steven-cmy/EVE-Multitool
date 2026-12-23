import { afterEach, describe, expect, it, vi } from 'vitest';

const online = vi.hoisted(() => ({ value: true }));
vi.mock('..', () => ({
  isBackendOnline: () => online.value,
  backendUrl: (path: string) => `https://backend.test${path}`,
}));

import { getContractDetail, getContractOrders, getContractsByType } from '../contracts';

const answer = (status: number, body: unknown = {}) =>
  vi.fn(async () => ({ ok: status < 400, status, json: async () => body }));

afterEach(() => {
  online.value = true;
});

describe('合同接口', () => {
  it('旧版本后端没有收购合同时当作空', async () => {
    const result = await getContractOrders(34, undefined, answer(200, { snapshotAt: 5, orders: [] }));
    expect(result).toEqual({ snapshotAt: 5, orders: [], buyOrders: [] });
  });

  it('按物品查：后端不在线或出错都是 undefined，不在线时不发请求', async () => {
    const body = { typeId: 34, snapshotAt: 5, contracts: [], structureNames: {} };
    const ok = answer(200, body);
    expect(await getContractsByType(34, ok)).toEqual(body);
    expect(ok).toHaveBeenCalledWith('https://backend.test/v1/contracts/by-type/34', expect.anything());
    expect(await getContractsByType(34, answer(503))).toBeUndefined();
    online.value = false;
    const unused = answer(200, body);
    expect(await getContractsByType(34, unused)).toBeUndefined();
    expect(unused).not.toHaveBeenCalled();
  });

  it('详情：404 是合同已经不在，其他失败是暂时取不到', async () => {
    expect(await getContractDetail(1, answer(404))).toBe('gone');
    expect(await getContractDetail(1, answer(503))).toBe('unavailable');
    const broken = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await getContractDetail(1, broken)).toBe('unavailable');
    online.value = false;
    expect(await getContractDetail(1, answer(200))).toBe('unavailable');
  });
});
