import { describe, expect, it } from 'vitest';
import { choiceLocation, choiceRequestQuery, parseChoice, parseChoiceRequest } from '../choice';

const queryOf = (location: unknown) => (location as { query: Record<string, unknown> }).query;

describe('发明、复制、反应和计划之间带的选择', () => {
  it('计划带过去的组件和发明设置能读回来', () => {
    const request = { typeID: 11999, plan: 'p1', invention: { t1: 'buy' as const, t1Price: 0, decryptor: 34201 } };
    expect(parseChoiceRequest(choiceRequestQuery(request))).toEqual(request);
    expect(parseChoiceRequest({ want: '11999' })).toBeUndefined();
  });
  it('带回计划：解码器、T1 来源和自己造的物品', () => {
    const choice = { typeID: 11999, plan: 'p1', invention: { t1: 'copy' as const, decryptor: 'auto' as const } };
    expect(parseChoice(queryOf(choiceLocation(choice)))).toMatchObject(choice);
    expect(parseChoice(queryOf(choiceLocation({ typeID: 30303, plan: 'p1', build: [30303, 16670] })))).toMatchObject({ build: [30303, 16670] });
  });
  it('研究后的等级带回计划，0 也有效', () => {
    expect(parseChoice(queryOf(choiceLocation({ typeID: 587, plan: 'p1', levels: { me: 0, te: 20 } })))).toMatchObject({ levels: { me: 0, te: 20 } });
  });
  it('不是从计划来的要有数量，写错的参数不采用', () => {
    expect(parseChoice({ choose: '11999' })).toBeUndefined();
    expect(parseChoice({ choose: '11999', qty: '3', t1: 'x', t1Price: '-1', decryptor: 'y', build: 'a,0' })).toEqual({ typeID: 11999, quantity: 3 });
  });
});
