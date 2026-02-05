import type { Model, DeepPartial, Definition } from './types';
import { model } from './model';

/**
 * redefine() - Creates a new Model definition by overriding the definitions of an existing Model.
 *
 * This function enables model inheritance and customization by:
 * 1. Shallow cloning the target model's configuration
 * 2. Merging new API definitions over the existing ones
 * 3. Re-analyzing to generate a correct descriptor for the new definition
 *
 * @template M - The Model type to redefine
 * @param target - The original Model to redefine
 * @param overrides - Partial API definitions to override. Can be the output of override().
 * @returns A new Model with the overridden definitions
 */
export function redefine<
  P extends Record<string, Definition>,
  D extends Record<string, Definition>,
  F extends Record<string, any>,
  Mo extends Record<string, any>,
  R,
>(
  target: Model<P, D, F, Mo, R>,
  overrides: DeepPartial<P>,
): Model<P, D, F, Mo, R> {
  // 1. Shallow clone the config
  const newConfig = { ...target._config };

  // 2. Merge new definitions over old ones
  const oldApi = newConfig.api || {};

  // Validation: Restrict to only existing keys
  for (const key in overrides) {
    if (!(key in oldApi)) {
      throw new Error(
        `⛔ REDEFINE ERROR: Property '${key}' does not exist in the base model. redefine() only supports overriding existing properties.`,
      );
    }
  }
  
  const mergedApi = { ...oldApi, ...(overrides as any) };
  newConfig.api = mergedApi;

  // 3. Re-analyze to generate correct descriptor for the new definition
  return model(newConfig as any) as Model<P, D, F, Mo, R>;
}
