import type { Model, DeepPartial } from './types';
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
export function redefine<M extends Model>(
  target: M,
  overrides: DeepPartial<Exclude<M['_config']['api'], undefined>>,
): M {
  // 1. Shallow clone the config
  const newConfig = { ...target._config };

  // 2. Merge new definitions over old ones
  const api = newConfig.api || (newConfig as any).props;
  if (api) {
    // Cast to any to bypass the DeepPartial vs Definition mismatch.
    // We trust that 'overrides' contains valid Definitions because override()
    // enforces value types at the call site.
    const merged = { ...api, ...(overrides as any) };
    if (newConfig.api) {
      newConfig.api = merged;
    } else {
      (newConfig as any).props = merged;
    }
  }

  // 3. Re-analyze to generate correct descriptor for the new definition
  return model(newConfig as any) as M;
}
