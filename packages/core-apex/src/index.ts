// Core exports for @effector/model-apex

export { model } from './model';
export { create, factory } from './factory';
export { action } from './action';
export { define } from './definitions';
export {
  unsafeZombieAccess,
  RuntimePanic,
  UNREACHABLE,
  RAW_UNIT,
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
} from './lifecycle';

// Type exports
export type {
  Model,
  ModelConfig,
  Definition,
  UnitKind,
  UnitDirection,
  StoreConfig,
  EventConfig,
  EffectConfig,
  DefStore,
  DefStoreWritable,
  DefEvent,
  DefEventCallable,
  DefAction,
  DefEffect,
  DefModel,
  DefUnion,
  DefGroup,
} from './types';

export type { UnreachableStore } from './lifecycle';
