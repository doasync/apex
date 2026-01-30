import type { Store } from 'effector';
import type { Definition, Model, ModelConfig } from './types';
import { analyzeModel } from './descriptor';
import { ValidateConfig } from './collision';

/**
 * Creates a feature definition for a Model instance.
 *
 * Supports three feature definition styles:
 * 1. **Static Feature** (no argument): Model is always active, returns the model itself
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
 * model - Creates a Model definition from a configuration object.
 *
 * The model function performs:
 * 1. Type-level validation using ValidateConfig (in type parameter constraint)
 * 2. AOT (Ahead-Of-Time) analysis via analyzeModel
 * 3. Runtime collision check for API vs features (for testing/debug)
 *
 * @template Props - The API definition type
 * @template deps - The deps definition type
 * @template Features - The features type (nested models)
 * @template Modes - The modes type (mode groups)
 * @template Result - The result type from the impl function
 * @param config - The model configuration
 * @returns A Model object with _config and $descriptor
 */
export function model<
  Props extends Record<string, Definition> = {},
  deps extends Record<string, Definition> = {},
  Features extends Record<string, any> = {},
  Modes extends Record<string, any> = {},
  Result = void,
>(
  config: ModelConfig<Props, deps, Features, Modes, Result> &
    ValidateConfig<Props, Features, Modes>,
): Model<Props, deps, Features, Modes, Result> {
  const $descriptor = analyzeModel(config as any);

  // Strict Fail-Fast Runtime Collision Checks
  // These provide runtime validation in addition to compile-time checks

  // 1. API vs Features
  const api = config.api || (config as any).props;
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

  // Attach the active() method to the model instance
  (baseObj as any).active = function (
    this: Model<any, any, any, any, any>,
    initialOrControl?: boolean | Store<boolean>,
  ) {
    return createFeatureDefinition(this, initialOrControl);
  };

  return baseObj as unknown as Model<Props, deps, Features, Modes, Result>;
}
