import { afterEach, describe, expect, it } from 'vitest';
import { computed, effectScope, ref, type EffectScope } from 'vue';
import { useSettled } from '@/shared/settled/useSettled';

let scope: EffectScope | undefined;
afterEach(() => scope?.stop());
const wait = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

describe('分段计算', () => {
  it('没算完时看到的是上一次的，连着改只算最后一次', async () => {
    const input = ref(1);
    const seen: number[] = [];
    const doubled = computed(() => {
      seen.push(input.value);
      return input.value * 2;
    });
    scope = effectScope();
    const { shown, busy } = scope.run(() => useSettled({ doubled }, { initial: { doubled: 0 } }))!;
    expect(shown.doubled.value).toBe(0);
    await wait();
    expect([shown.doubled.value, busy.value]).toEqual([2, false]);

    input.value = 2;
    input.value = 3;
    expect([shown.doubled.value, busy.value]).toEqual([2, true]);
    await wait();
    expect([shown.doubled.value, busy.value]).toEqual([6, false]);
    expect(seen).toEqual([1, 3]);
  });

  it('按需要的那几项，有人用才算，没人用就清掉', async () => {
    const input = ref(1);
    let count = 0;
    const heavy = computed(() => ((count += 1), input.value * 10));
    scope = effectScope();
    const { shown, need } = scope.run(() => useSettled({ heavy }, { initial: { heavy: 0 }, lazy: ['heavy'] }))!;
    await wait();
    expect([shown.heavy.value, count]).toEqual([0, 0]);

    const panel = effectScope();
    panel.run(() => need('heavy'));
    await wait();
    expect(shown.heavy.value).toBe(10);

    panel.stop();
    expect(shown.heavy.value).toBe(0);
    input.value = 2;
    await wait();
    expect(count).toBe(1);
  });

  it('要等的时候接着看上一次的，等完才换', async () => {
    const [input, loading] = [ref(1), ref(false)];
    const doubled = computed(() => (loading.value ? undefined : input.value * 2));
    scope = effectScope();
    const { shown, busy } = scope.run(() => useSettled({ doubled }, { initial: {}, hold: (last) => loading.value && last.doubled !== undefined }))!;
    await wait();
    expect(shown.doubled.value).toBe(2);

    loading.value = true;
    input.value = 5;
    await wait();
    expect([shown.doubled.value, busy.value]).toEqual([2, true]);

    loading.value = false;
    await wait();
    expect([shown.doubled.value, busy.value]).toEqual([10, false]);
  });
});
