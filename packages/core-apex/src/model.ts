import type { Store } from 'effector';
import type { Definition, Model, ModelConfig } from './types';
import { analyzeModel } from './descriptor';
import { ValidateConfig } from './collision';
import type { Generic } from './mapper';
import { T_MARKER } from './mapper';
import { create } from './factory';

/**
 * Creates a feature definition for a Model instance.
 *
 * Supports three feature definition styles:
 * 1. **Static Feature** (no argument): Model is always active, returns model itself
 * 2. **Dynamic Manual Feature** (boolean): Model with manual control API (enable, disable, toggle)
 * 3. **Dynamic Reactive Feature** (Store<boolean>): Model controlled externally
 *
 * @internal This function is attached to Model instances as a method
 */
function createFeatureDefinition(
  model: Model<any, any, any, any, any>,
  initialOrControl?: boolean | Store<boolean>,
): any {
  // No argument: Static feature (always on)
  if (initialOrControl === undefined) {
    return model;
  }

  // Boolean argument: Dynamic manual feature with initial state
  if (typeof initialOrControl === 'boolean') {
    return {
      __type: 'dynamic' as const,
      model,
      initial: initialOrControl,
    };
  }

  // Store argument: Dynamic reactive feature
  return {
    __type: 'reactive' as const,
    model,
    $control: initialOrControl,
  };
}

/**
 * GenericMapping - Stores generic type mapping information.
 *
 * Maps property names to generic type markers for later type replacement.
 */
interface GenericMapping {
  [key: string]: Generic<string>;
}

/**
 * model - Creates a Model definition from a configuration object.
 *
 * The model function performs:
 * 1. Type-level validation using ValidateConfig (in type parameter constraint)
 * 2. AOT (Ahead-Of-Time) analysis via analyzeModel
 * 3. Runtime collision check for API vs features (for testing/debug)
 *
 * V2.0 Changes:
 * - Model is a passive Blueprint (Schema)
 * - All instantiation must use the `create()` function
 * - Model.use() is REMOVED
 * - mapGeneric() is preserved for model specialization
 *
 * @template Props - The API definition type
 * @template deps - The deps definition type
 * @template Features - The features type (nested models)
 * @template Modes - The modes type (mode groups)
 * @template Result - The result type from the setup function
 * @param config - The model configuration
 * @returns A Model object with _config and $descriptor
 */
export function model<
  Props extends { [K in keyof Props]: Definition } = {},
  deps extends { [K in keyof deps]: Definition } = {},
  Features extends Record<string, any> = {},
  Modes extends Record<string, any> = {},
  Result = void,
>(
  config: ModelConfig<Props, deps, Features, Modes, Result> &
    ValidateConfig<Props, Features, Modes>,
): Model<Props, deps, Features, Modes, Result> {
  const $descriptor = analyzeModel(config);

  // Strict Fail-Fast Runtime Collision Checks
  // These provide runtime validation in addition to compile-time checks

  // 1. API vs Features
  const api = config.api;
  if (api && config.features) {
    for (const k in api) {
      if (k in config.features) {
        throw new Error(`⛔ CONFIG ERROR: Prop name '${k}' collides with a Feature name.`);
      }
    }
  }

  // 2. API vs Modes
  if (api && config.modes) {
    for (const k in api) {
      if (k in config.modes) {
        throw new Error(`⛔ CONFIG ERROR: Prop name '${k}' collides with a Mode Group name.`);
      }
    }
  }

  // 3. Features vs Modes
  if (config.features && config.modes) {
    for (const k in config.features) {
      if (k in config.modes) {
        throw new Error(`⛔ CONFIG ERROR: Feature name '${k}' collides with a Mode Group name.`);
      }
    }
  }

  const baseObj = {
    _config: config,
    $descriptor,
  };

  // Attach active() method to model instance
  baseObj.active = function (
    this: Model<any, any, any, any, any>,
    initialOrControl?: boolean | Store<boolean>,
  ) {
    return createFeatureDefinition(this, initialOrControl);
  };

  // Attach mapGeneric() method to model instance
  // This creates a new "template" from an existing model definition
  // by marking certain properties as generic type parameters
  baseObj.mapGeneric = function (
    this: Model<any, any, any, any, any>,
    mapping: GenericMapping,
  ): Model<any, any, any, any, any> {
    // Return a new object to avoid mutation (Blueprint pattern)
    const cloned = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    cloned.__genericMapping = mapping;
    return cloned;
  };

  // NOTE: In v2.0, Model.use() is REMOVED
  // All instantiation must use the create() function
  // mapGeneric() is preserved for model specialization (Blueprint pattern)

  return baseObj as unknown as Model<Props, deps, Features, Modes, Result>;
}
