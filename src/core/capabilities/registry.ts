/**
 * 能力提供者注册表：一类能力（价格、击杀……）可以有多个提供者，
 * 同一时刻只有一个在用。调用方只依赖能力接口，不关心提供者是谁，
 * 以后换成自建后端时只需注册新的提供者并切换。
 */
export interface Capability<T> {
  readonly name: string;
  /** 注册一个提供者；同名会覆盖。第一个注册的会成为当前提供者 */
  register(id: string, provider: T): void;
  /** 切换当前提供者；id 未注册时抛错 */
  use(id: string): void;
  /** 当前提供者 */
  current(): T;
  currentId(): string;
  ids(): string[];
}

export const createCapability = <T>(name: string, defaultId: string, defaultProvider: T): Capability<T> => {
  const providers = new Map<string, T>([[defaultId, defaultProvider]]);
  let active = defaultId;
  return {
    name,
    register(id, provider) {
      providers.set(id, provider);
    },
    use(id) {
      if (!providers.has(id)) {
        throw new Error(`capability "${name}": provider "${id}" is not registered`);
      }
      active = id;
    },
    current: () => providers.get(active) as T,
    currentId: () => active,
    ids: () => [...providers.keys()],
  };
};
