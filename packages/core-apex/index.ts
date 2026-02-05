/**
 * @fileoverview Public entry point for the core-apex package.
 * Exports the core primitives for building Effector models.
 */

// Model Definition & Configuration
export { model } from './src/model';
export type {
  Model,
  ModelConfig,
  ModelDescriptor,
  ModelConfigV2,
  SetupContext,
  SetupEnvironment,
} from './src/types';

// Definition Construction
export { define } from './src/definitions';

// Instance Factory
export { create } from './src/factory';
export type { CreateOptions } from './src/types';

// Path Utilities & Overrides
export { override } from './src/paths';
export type { Path, PathValue } from './src/paths';

// Model Redefinition (Inheritance)
export { redefine } from './src/redefine';

// Lifecycle & low-level Utilities
export {
  unsafeZombieAccess,
  RAW_UNIT,
  UNREACHABLE,
  LifecycleCtrl,
} from './src/lifecycle';

// Runtime safety
export { RuntimePanic } from './src/accessor';

// Definition Types
export type {
  PortDirection,
  DefStoreWritable,
  DefEventCallable,
  DefEffectCallable,
  DefOptional,
} from './src/types';

// Action Helper
export { action } from './src/action';

// No-op Utilities
export { createNoopUnit } from './src/noop';

// Types
export type { DeepPartial, InferInstance } from './src/types';
