import type { paths } from './schema';

/**
 * 从生成的 ESI 规范类型（`schema.d.ts`）里按路径取响应和参数类型。
 * ESI 的响应形状都用这里的类型，不要再手写。
 */

type JsonOf<Operation> = Operation extends {
  responses: { 200: { content: { 'application/json': infer Body } } };
}
  ? Body
  : never;

type PathsWith<Method extends 'get' | 'post'> = {
  [P in keyof paths]: paths[P] extends Record<Method, { responses: unknown }> ? P : never;
}[keyof paths];

export type GetPath = PathsWith<'get'>;
export type PostPath = PathsWith<'post'>;

/** `GET` 的 200 响应体 */
export type EsiGet<P extends GetPath> = JsonOf<paths[P]['get']>;
/** `POST` 的 200 响应体 */
export type EsiPost<P extends PostPath> = JsonOf<paths[P]['post']>;

type ParametersOf<P extends GetPath> = paths[P]['get'] extends { parameters: infer Parameters }
  ? Parameters
  : never;

type Part<Parameters, Key extends 'path' | 'query'> = Parameters extends {
  [K in Key]: infer Value extends object;
}
  ? { [K in Key]: Value }
  : { [K in Key]?: never };

/** `GET` 的路径参数和查询参数 */
export type GetParams<P extends GetPath> = Part<ParametersOf<P>, 'path'> &
  Part<ParametersOf<P>, 'query'>;
