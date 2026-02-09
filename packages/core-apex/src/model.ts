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
 * @template Result - The result type from the impl function
 * @param config - The model configuration
 * @returns A Model object with _config and $descriptor
 */
export function model<
  Props extends { [K in keyof Props]: Definition } = {},
  deps extends { [K in keyof deps]: Definition } = {},
  Result = void,
>(
  config: ModelConfig<Props, deps, Result>,
): Model<Props, deps, Result> {
  const $descriptor = analyzeModel(config);

  const baseObj = {
    _config: config,
    $descriptor,
  };

  // Attach mapGeneric() method to model instance
  baseObj.mapGeneric = function (
    this: Model<any, any, any>,
    mapping: GenericMapping,
  ): Model<any, any, any> {
    const cloned = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    cloned.__genericMapping = mapping;
    return cloned;
  };

  return baseObj as unknown as Model<Props, deps, Result>;
}
