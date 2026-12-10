import { describe, expect, it } from 'vitest';
import { redact } from '../log';

const JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln';

describe('redact', () => {
  it('按字段名替换 token 类字段', () => {
    expect(
      redact({
        access_token: 'a',
        refresh_token: 'b',
        Authorization: 'c',
        code: 'd',
        code_verifier: 'e',
        keep: 1,
      }),
    ).toEqual({
      access_token: '[redacted]',
      refresh_token: '[redacted]',
      Authorization: '[redacted]',
      code: '[redacted]',
      code_verifier: '[redacted]',
      keep: 1,
    });
  });

  it('字符串里的 JWT 和 Bearer 被替换', () => {
    expect(redact(`got ${JWT} here`)).toBe('got [redacted] here');
    expect(redact('Authorization: Bearer abc.DEF-123')).toBe('Authorization: Bearer [redacted]');
  });

  it('嵌套对象、数组和 Error 也处理，且不修改原对象', () => {
    const input = { headers: { authorization: `Bearer ${JWT}` }, list: [{ token: 'x' }] };
    const out = JSON.stringify(redact({ input, err: new Error(`bad ${JWT}`) }));
    expect(out).not.toContain(JWT);
    expect(out).not.toContain('"x"');
    expect(input.list[0]!.token).toBe('x');
  });

  it('循环引用不会无限递归', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => redact(a)).not.toThrow();
  });
});
