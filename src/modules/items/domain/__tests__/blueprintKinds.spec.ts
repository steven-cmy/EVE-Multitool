import { describe, expect, it } from 'vitest';
import { BLUEPRINT_COPYABLE, BLUEPRINT_INVENTED, BLUEPRINT_SOLD } from '@/core/sde';
import { blueprintKinds, originalOnly, shownKind } from '../blueprintKinds';

const T1 = BLUEPRINT_SOLD | BLUEPRINT_COPYABLE;
const T2 = BLUEPRINT_COPYABLE | BLUEPRINT_INVENTED;

describe('blueprintKinds', () => {
  it('T1 两种都有；T2 只确认有拷贝；势力蓝图没有依据就都不标', () => {
    expect(blueprintKinds(T1)).toEqual({ bp: true, bpc: true });
    expect(blueprintKinds(T2)).toEqual({ bp: false, bpc: true });
    expect(blueprintKinds(BLUEPRINT_COPYABLE)).toEqual({ bp: false, bpc: false });
  });

  it('公开合同和 LP 商店补上依据', () => {
    expect(blueprintKinds(T2, { original: true })).toEqual({ bp: true, bpc: true });
    expect(blueprintKinds(0, { copy: true })).toEqual({ bp: false, bpc: true });
    expect(blueprintKinds(0, { lpStore: true })).toEqual({ bp: false, bpc: true });
  });

  it('反应公式只有原版，不用切换', () => {
    expect(originalOnly(BLUEPRINT_SOLD, blueprintKinds(BLUEPRINT_SOLD))).toBe(true);
    expect(originalOnly(T1, blueprintKinds(T1))).toBe(false);
    expect(originalOnly(0, blueprintKinds(0))).toBe(false);
  });

  it('想看的那种没有依据时换成有依据的，都没有就照想看的', () => {
    expect(shownKind({ bp: false, bpc: true }, 'bp')).toBe('bpc');
    expect(shownKind({ bp: true, bpc: true }, 'bpc')).toBe('bpc');
    expect(shownKind({ bp: false, bpc: false }, 'bpc')).toBe('bpc');
    expect(shownKind({ bp: false, bpc: false })).toBe('bp');
  });
});
