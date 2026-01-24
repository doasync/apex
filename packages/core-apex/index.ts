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
export { unsafeZombieAccess, RAW_UNIT } from './src/lifecycle';

// Types
export type { DeepPartial, InferInstance } from './src/types';
