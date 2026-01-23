// ============================================================================
// 1. Definition Types (Strict API)
// ============================================================================

export type DefStore<T> = { kind: 'store'; default: T };
export type DefEvent<T> = { kind: 'event'; _payload?: T };
export type DefVal<T> = { kind: 'val'; value: T };
export type DefDerived<T> = { kind: 'derived'; _type?: T };
export type DefEffect<P, D, F = Error> = {
  kind: 'effect';
  _p?: P;
  _d?: D;
  _f?: F;
};
export type DefArray<T> = { kind: 'array'; default: T[] };

export type Definition =
  | DefStore<unknown>
  | DefEvent<unknown>
  | DefVal<unknown>
  | DefDerived<unknown>
  | DefEffect<unknown, unknown, unknown>
  | DefArray<unknown>;

export const define = {
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),
  derived: <T>(): DefDerived<T> => ({
    kind: 'derived',
    _type: undefined as any as T,
  }),
  effect: <P = any, D = any, F = Error>(): DefEffect<P, D, F> => ({
    kind: 'effect',
    _p: undefined,
    _d: undefined,
    _f: undefined,
  }),
  array: <T>(initial: T[] = []): DefArray<T> => ({
    kind: 'array',
    default: initial,
  }),
};
