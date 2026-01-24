import type { ModelConfig, ModelDescriptor } from './types';
import { INSTANCES } from './lifecycle';
import {
  GeneratedAccessor,
  defineProp,
  defineFeature,
  defineModeGroup,
} from './accessor';

/**
 * analyzeModel - Performs AOT (Ahead-Of-Time) analysis of a model configuration.
 *
 * This function calculates memory offsets for props, features, and modes,
 * and generates an accessor class with properties defined on its prototype.
 *
 * The generated descriptor contains:
 * - Props: Direct property access with offset and initial value
 * - Features: Nested model accessors with their own offsets
 * - Modes: Mode groups with case-specific accessors
 * - AccessorClass: A dynamically generated class with all properties defined
 *
 * @param config - The model configuration to analyze
 * @returns A ModelDescriptor containing offset information and the AccessorClass
 */
export function analyzeModel(
  config: ModelConfig<any, any, any, any, any>,
): ModelDescriptor {
  let offset = 0;
  const props: Record<string, any> = {};
  const features: Record<string, any> = {};
  const modes: Record<string, any> = {};

  // Analyze props - calculate offsets and store initial values
  if (config.props) {
    for (const key in config.props) {
      const def = config.props[key];
      props[key] = {
        kind: def.kind,
        offset: offset++,
        initial: (def as any).default ?? (def as any).value,
      };
    }
  }

  // Analyze features - calculate offsets and recursively analyze nested models
  if (config.features) {
    for (const key in config.features) {
      const featureModel = config.features[key];
      const desc = featureModel.$descriptor || analyzeModel(featureModel._config);
      features[key] = { offset, descriptor: desc };
      offset += desc.totalSize;
    }
  }

  // Analyze modes - calculate offsets for each mode group case
  if (config.modes) {
    for (const groupName in config.modes) {
      modes[groupName] = { cases: {} };
      for (const caseName in config.modes[groupName].cases) {
        const caseModel = config.modes[groupName].cases[caseName];
        const desc = caseModel.$descriptor || analyzeModel(caseModel._config);
        modes[groupName].cases[caseName] = { offset, descriptor: desc };
        offset += desc.totalSize;
      }
    }
  }

  // Generate the accessor class for this model
  class ModelAccessor extends GeneratedAccessor {}

  // Define properties on the accessor prototype
  for (const key in props) {
    defineProp(ModelAccessor.prototype, key, props[key]);
  }

  // Define feature accessors on the prototype
  for (const key in features) {
    defineFeature(ModelAccessor.prototype, key, features[key], INSTANCES);
  }

  // Define mode group accessors on the prototype
  for (const groupName in modes) {
    defineModeGroup(ModelAccessor.prototype, groupName, modes[groupName], INSTANCES);
  }

  return {
    props,
    features,
    modes,
    totalSize: offset,
    AccessorClass: ModelAccessor as any,
  };
}
