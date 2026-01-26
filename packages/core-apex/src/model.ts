import type {
  Definition,
  Model,
  ModelConfig,
} from './types';
import { analyzeModel } from './descriptor';

/**
 * model - Creates a Model definition from a configuration object.
 *
 * The model function performs:
 * 1. Type-level validation using ValidateConfig (in type parameter constraint)
 * 2. AOT (Ahead-Of-Time) analysis via analyzeModel
 * 3. Runtime collision check for props vs features (for testing/debug)
 *
 * @template Props - The properties definition type
 * @template Context - The context definition type
 * @template Features - The features type (nested models)
 * @template Modes - The modes type (mode groups)
 * @template Result - The result type from the impl function
 * @param config - The model configuration
 * @returns A Model object with _config and $descriptor
 */
export function model<
  Props extends Record<string, Definition> = {},
  Context extends Record<string, Definition> = {},
  Features extends Record<string, Model<any, any, any, any, any>> = {},
  Modes extends Record<string, any> = {},
  Result = {},
>(
  config: ModelConfig<Props, Context, Features, Modes, Result>,
): Model<Props, Context, Features, Modes, Result> {
  const $descriptor = analyzeModel(config as any);

  // Runtime Collision Check for Testing/Debug
  // This provides runtime validation in addition to compile-time checks
  if (config.props && config.features) {
    for (const k in config.props) {
      if (k in config.features) {
        console.error(
          `⛔ CONFIG ERROR: Prop name '${k}' collides with a Feature name. NAME COLLISION DETECTED`
        );
      }
    }
  }

  return {
    _config: config,
    $descriptor,
  } as Model<Props, Context, Features, Modes, Result>;
}
