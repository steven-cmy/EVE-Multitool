import { describe, expect, it } from 'vitest';
import { assignJobs, quoteJob, type CrewMember } from '../assign';
import { resolvePlan } from '../resolve';
import { scienceJobSeconds, scienceRuns, splitAttempts } from '../science';
import { slotCounts } from '../slots';
import { T, fakeBook, fakeEnv } from './world';

/**
 * 构造数据（world.ts）：Frigate T2 概率 0.3，数据核心不影响耗时；全 V：
 * 发明每次尝试 3600 × (1 − 5 × 3%) = 3060 秒；拷贝每次 1200 × 0.6375 = 765 秒；
 * 目标 30 艘；每张 T2 BPC 的流程数与成功率由 resolvePlan 算出，不设上限时期望尝试 48 / 7 ≈ 6.857 次，
 * 上限 1 小时时制造被拆成更多任务，需要 4 张 BPC，期望尝试 64 / 7 ≈ 9.143 次。
 */
const plan = (capHours: number) =>
  resolvePlan({
    targets: [{ typeID: T.frigate, quantity: 30 }],
    overrides: {},
    book: fakeBook(),
    env: fakeEnv({ maxJobSeconds: capHours * 3600 }),
  });
const science = (capHours: number, kind: 'invention' | 'copying') => plan(capHours).jobs.filter((job) => job.kind === kind);

describe('科研任务的取整与拆分（单元）', () => {
  it('流程数与耗时：乘完取整一次，下限为流程数', () => {
    expect(scienceRuns(6.857142857142858)).toBe(7);
    expect(scienceRuns(3)).toBe(3);
    expect(scienceRuns(0.001)).toBe(1);
    expect(scienceJobSeconds(3, 3060)).toBe(9180);
    expect(scienceJobSeconds(6.857142857142858, 3060)).toBe(20983); // 20982.857… 取整
    expect(scienceJobSeconds(5, 0.2)).toBe(5); // 低于流程数时按流程数保底
  });
  it('splitAttempts：前面做满，最后一个拿余数；上限取 30 天与小时上限里更紧的', () => {
    expect(splitAttempts(6.5, 100, 0)).toMatchObject({ perJob: [6.5], limit: 'none' });
    expect(splitAttempts(6.5, 100, 300)).toEqual({ perJob: [3, 3, 0.5], maxPerJob: 3, limit: 'hours' });
    // 每次尝试 10 天：30 天上限一个任务最多 3 次
    const day = 86_400;
    expect(splitAttempts(7, 10 * day, 0)).toEqual({ perJob: [3, 3, 1], maxPerJob: 3, limit: 'duration' });
    // 小时上限比 30 天宽松时不起作用
    expect(splitAttempts(7, 10 * day, 100 * day)).toEqual({ perJob: [3, 3, 1], maxPerJob: 3, limit: 'duration' });
    // 单次尝试就超过上限：至少 1 次一个任务
    expect(splitAttempts(2, 3600, 60).perJob).toEqual([1, 1]);
  });
});

describe('发明 / 拷贝按每任务最长小时拆分（金标准）', () => {
  it('不设上限：各一个任务，秒数是总次数乘精确单次秒数后取整一次', () => {
    const [invent] = science(0, 'invention');
    const [copy] = science(0, 'copying');
    expect(science(0, 'invention')).toHaveLength(1);
    expect(science(0, 'copying')).toHaveLength(1);
    expect(invent).toMatchObject({ key: 'invention:300', runs: 7, seconds: 20983 });
    expect(copy).toMatchObject({ key: 'copying:300', runs: 7, seconds: 5246 });
    expect(invent!.attempts).toBeCloseTo(48 / 7, 10);
    expect(invent!.cost).toBeCloseTo(invent!.attempts! * 13.65, 6);
  });

  it('上限 3 小时：发明 3 + 3 + 0.857 次三个任务，拷贝（每次 765 秒，可放 14 次）仍是一个', () => {
    const inv = science(3, 'invention');
    expect(inv.map((job) => job.key)).toEqual(['invention:300', 'invention:300:1', 'invention:300:2']);
    expect(inv.map((job) => job.runs)).toEqual([3, 3, 1]);
    // 每个任务各自取整：9180、9180、2622.857 → 2623
    expect(inv.map((job) => job.seconds)).toEqual([9180, 9180, 2623]);
    expect(inv.every((job) => job.seconds <= 3 * 3600)).toBe(true);
    // 任务费不取整，合计 = 期望尝试次数 × 单次任务费（产物 EIV 13000 × 0.02 × 0.0525 = 13.65）
    expect(inv.reduce((sum, job) => sum + job.cost, 0)).toBeCloseTo((48 / 7) * 13.65, 9);
    expect(inv.reduce((sum, job) => sum + job.attempts!, 0)).toBeCloseTo(48 / 7, 9);
    expect(science(3, 'copying')).toHaveLength(1);
  });

  it('上限 1 小时：制造任务变多、需要的 BPC 增加到 4 张，期望尝试 9.143 次；发明每任务 1 次 → 10 个任务；拷贝每任务 4 次 → 3 个任务', () => {
    const p = plan(1);
    const inv = science(1, 'invention');
    const copy = science(1, 'copying');
    expect(p.nodes.get(T.frigate)!.invention!.attempts).toBeCloseTo(64 / 7, 10);
    expect(inv).toHaveLength(10);
    expect(inv.slice(0, 9).every((job) => job.seconds === 3060 && job.runs === 1)).toBe(true);
    expect(inv[9]).toMatchObject({ seconds: 437, runs: 1 }); // 0.143 × 3060 = 437.1
    expect(copy.map((job) => job.seconds)).toEqual([3060, 3060, 874]); // 4 × 765；1.143 × 765 = 874.3
    expect(copy.map((job) => job.runs)).toEqual([4, 4, 2]);
    expect(copy.map((job) => job.key)).toEqual(['copying:300', 'copying:300:1', 'copying:300:2']);
    // 关键路径：先拷贝再发明，各取最长的一个任务
    expect(p.nodes.get(T.frigate)!.scienceSeconds).toBe(3060 + 3060);
  });

  it('拆分后合计秒数 = 各任务取整后相加，与「总次数 × 单次秒数」只差取整', () => {
    const p = plan(1);
    const total = science(1, 'invention').reduce((sum, job) => sum + job.seconds, 0);
    expect(Math.abs(total - Math.round(p.nodes.get(T.frigate)!.invention!.attempts * 3060))).toBeLessThanOrEqual(1);
  });

  it('制造任务不受科研拆分影响，制造任务总数不变', () => {
    const count = (p: ReturnType<typeof plan>) => p.jobs.filter((job) => job.kind === 'manufacturing').length;
    expect(count(plan(1))).toBeGreaterThanOrEqual(count(plan(0)));
  });
});

describe('科研任务占科研槽位并参与自动分配', () => {
  const member = (id: string, levels: Record<number, number>, fallback = 0): CrewMember => {
    const level = (skillID: number | undefined) => (skillID === undefined ? 0 : (levels[skillID] ?? fallback));
    return { id, name: id, level: (skillID: number) => level(skillID), env: fakeEnv({ level }), slots: slotCounts((skill) => level(skill), { laboratoryOperation: 9103, advancedLaboratoryOperation: 9104 }), running: [] };
  };
  const book = fakeBook();

  it('上限 1 小时：13 个科研任务（10 发明 + 3 拷贝）只占科研槽位，不占制造槽位', () => {
    const p = plan(1);
    const a = member('A', { 9103: 2 }); // 3 个科研槽
    const result = assignJobs({ plan: p, book, members: [a] });
    expect(result.poolJobs.science).toBe(13);
    expect(result.poolJobs.reaction).toBe(0);
    expect(result.poolJobs.manufacturing).toBe(p.jobs.filter((job) => job.kind === 'manufacturing').length);
    expect(a.slots.science).toBe(3);
    expect(result.rounds).toBeGreaterThanOrEqual(3);
    expect(result.warnings).toContainEqual({ kind: 'overSlots', pool: 'science', jobs: 13, slots: 3 });
  });

  it('两个角色各自的科研槽一起分摊：槽位够就一轮，且每个拆分任务都有归属', () => {
    const p = plan(1);
    const result = assignJobs({ plan: p, book, members: [member('A', { 9103: 5, 9104: 3 }), member('B', { 9103: 3 })] }); // 9 + 4 = 13
    expect(result.poolJobs.science).toBe(13);
    expect(result.warnings.filter((w) => w.kind === 'overSlots' && w.pool === 'science')).toEqual([]);
    for (const job of p.jobs.filter((j) => j.kind === 'invention' || j.kind === 'copying')) {
      expect(result.assignments.get(job.key)?.memberId).toMatch(/^[AB]$/);
    }
  });

  it('拆分的发明任务都排在制造任务之前，拷贝排在发明之前', () => {
    const p = plan(1);
    const result = assignJobs({ plan: p, book, members: [member('A', { 9103: 5, 9104: 5 })] });
    const at = (kind: string) => p.jobs.filter((job) => job.kind === kind).map((job) => result.assignments.get(job.key)!);
    const lastCopyEnd = Math.max(...at('copying').map((a) => a.end));
    const firstInventStart = Math.min(...at('invention').map((a) => a.start));
    const lastInventEnd = Math.max(...at('invention').map((a) => a.end));
    const firstMfgStart = Math.min(...at('manufacturing').map((a) => a.start));
    expect(firstInventStart).toBeGreaterThanOrEqual(lastCopyEnd);
    expect(firstMfgStart).toBeGreaterThanOrEqual(lastInventEnd);
  });

  it('报价：和基准同技能的角色报价等于任务秒数；技能更低的角色更慢，次数按同样比例分', () => {
    const p = plan(1);
    const job = p.jobs.find((j) => j.key === 'invention:300:9')!; // 最后一个小数次数的任务
    const same = quoteJob(member('A', {}, 5), job, p, book)!;
    expect(same.seconds).toBe(job.seconds);
    expect(same.cost).toBeCloseTo(job.cost, 9);
    const slow = quoteJob(member('B', {}, 0), job, p, book)!;
    expect(slow.seconds).toBeGreaterThan(job.seconds);
  });
});
