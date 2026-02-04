import type {
  ModelConfig,
  ModelDescriptor,
  ModeManagerMetadata,
  FeatureManagerMetadata,
  InjectConfig,
  ModeCase,
  FeatureDefinition,
} from './types';
import { INSTANCES } from './lifecycle';
import {
  GeneratedAccessor,
  defineProp,
  defineFeature,
  defineModeGroup,
  defineModeManagers,
  defineFeatureManagers,
  defineManagersRoot,
} from './accessor';

/**
 * Helper function to check if an object is a legacy mode group (has 'source' property).
 *
 * @param modeGroup - The mode group configuration to check
 * @returns true if this is a legacy mode group, false otherwise
 */
function isLegacyModeGroup(
  modeGroup: unknown,
): modeGroup is { source: unknown; match?: unknown; cases: unknown } {
  return (
    typeof modeGroup === 'object' &&
    modeGroup !== null &&
    'source' in modeGroup &&
    'cases' in modeGroup
  );
}

/**
 * Helper function to check if a feature definition is a model reference.
 *
 * @param featureDef - The feature definition to check
 * @returns true if this is a direct Model reference, false otherwise
 */
function isModelReference(featureDef: unknown): featureDef is { $descriptor?: any; _config?: any } {
  return (
    typeof featureDef === 'object' &&
    featureDef !== null &&
    ('$descriptor' in featureDef || '_config' in featureDef)
  );
}

/**
 * Helper function to check if a mode case is a configuration object.
 *
 * @param modeCase - The mode case to check
 * @returns true if this is a configuration object, false otherwise
 */
function isModeCaseConfig(
  modeCase: unknown,
): modeCase is { model: unknown; props?: unknown; inject?: unknown } {
  return typeof modeCase === 'object' && modeCase !== null && 'model' in modeCase;
}

/**
 * Helper function to get the model from a mode case (either direct reference or config object).
 *
 * @param modeCase - The mode case to extract the model from
 * @returns The Model reference
 */
function getModelFromModeCase(modeCase: ModeCase<any>): { $descriptor?: any; _config?: any } {
  if (isModeCaseConfig(modeCase)) {
    return modeCase.model as { $descriptor?: any; _config?: any };
  }
  return modeCase;
}

/**
 * Analyzes a mode group configuration and generates metadata.
 *
 * @param groupName - The name of the mode group
 * @param modeGroup - The mode group configuration (flat or legacy)
 * @param offset - The current memory offset
 * @returns Object containing modes metadata, new offset, manager metadata, and inject configs
 */
function analyzeModeGroup(
  groupName: string,
  modeGroup: unknown,
  offset: number,
): {
  modes: Record<string, { cases: Record<string, { offset: number; descriptor: any }> }>;
  newOffset: number;
  managerMetadata: ModeManagerMetadata | null;
  injectConfigs: InjectConfig[];
  hasLegacyModes: boolean;
} {
  const modes: Record<string, { cases: Record<string, { offset: number; descriptor: any }> }> = {};
  const injectConfigs: InjectConfig[] = [];
  let newOffset = offset;

  // Check if this is a legacy mode group (source/match/cases structure)
  if (isLegacyModeGroup(modeGroup)) {
    console.warn(
      `[Apex] Legacy mode structure detected for mode group '${groupName}'. 'source/match/cases' is deprecated. Please use flat mode configuration: { groupName: { caseA: ModelA, caseB: ModelB } }`,
    );

    modes[groupName] = { cases: {} };
    const cases = modeGroup.cases as Record<string, any>;
    for (const caseName in cases) {
      const caseModel = cases[caseName];
      const desc = (caseModel as any).$descriptor || analyzeModel((caseModel as any)._config);
      modes[groupName].cases[caseName] = { offset: newOffset, descriptor: desc };
      newOffset += desc.totalSize;
    }

    return {
      modes,
      newOffset,
      managerMetadata: null, // Legacy modes don't have manager API
      injectConfigs,
      hasLegacyModes: true,
    };
  }

  // Parse as flat mode configuration
  const flatGroup = modeGroup as Record<string, ModeCase<any>>;
  modes[groupName] = { cases: {} };
  const cases: string[] = [];

  for (const caseName in flatGroup) {
    const modeCase = flatGroup[caseName];
    const model = getModelFromModeCase(modeCase);
    const desc = (model as any).$descriptor || analyzeModel((model as any)._config);
    modes[groupName].cases[caseName] = { offset: newOffset, descriptor: desc };
    newOffset += desc.totalSize;
    cases.push(caseName);

    // Check for inject function in mode case configuration
    if (isModeCaseConfig(modeCase) && typeof modeCase.inject === 'function') {
      injectConfigs.push({
        modeGroup: groupName,
        caseName,
        injectFn: modeCase.inject as (scope: any) => Partial<any>,
      });
    }
  }

  // Generate manager metadata for flat mode group
  const managerMetadata: ModeManagerMetadata = {
    groupName,
    cases,
    hasManager: true, // Flat modes always have manager API
  };

  return {
    modes,
    newOffset,
    managerMetadata,
    injectConfigs,
    hasLegacyModes: false,
  };
}

/**
 * Analyzes a feature definition and generates metadata.
 *
 * @param key - The feature key name
 * @param featureDef - The feature definition
 * @param offset - The current memory offset
 * @returns Object containing feature metadata, new offset, and manager metadata
 */
function analyzeFeature(
  key: string,
  featureDef: FeatureDefinition,
  offset: number,
): {
  features: Record<string, { offset: number; descriptor: any }>;
  newOffset: number;
  managerMetadata: FeatureManagerMetadata | null;
} {
  const features: Record<string, { offset: number; descriptor: any }> = {};
  let model: any;
  let featureType: 'dynamic' | 'reactive' | 'static' = 'static';
  let hasManager = false;
  let initial: boolean | undefined = undefined;

  if (isModelReference(featureDef)) {
    // Static feature - direct model reference
    model = featureDef;
    featureType = 'static';
    hasManager = false;
  } else if ('__type' in featureDef) {
    // Dynamic or reactive feature
    model = featureDef.model;
    if (featureDef.__type === 'dynamic') {
      featureType = 'dynamic';
      hasManager = true;
      initial = (featureDef as any).initial;
    } else if (featureDef.__type === 'reactive') {
      featureType = 'reactive';
      hasManager = true; // Reactive features have read-only manager API
    }
  } else {
    throw new Error(
      `[Apex] Invalid feature definition for '${key}'. Expected a Model, dynamic feature definition, or reactive feature definition.`,
    );
  }

  const desc = model.$descriptor || analyzeModel(model._config);
  features[key] = { offset, descriptor: desc };

  const managerMetadata: FeatureManagerMetadata = { key, type: featureType, hasManager, initial };

  return {
    features,
    newOffset: offset + desc.totalSize,
    managerMetadata,
  };
}

/**
 * analyzeModel - Performs AOT (Ahead-Of-Time) analysis of a model configuration.
 *
 * This function calculates memory offsets for API, features, and modes,
 * and generates an accessor class with properties defined on its prototype.
 *
 * The generated descriptor contains:
 * - API: Direct property access with offset and initial value
 * - Features: Nested model accessors with their own offsets
 * - Modes: Mode groups with case-specific accessors
 * - Manager Metadata: For generating manager APIs at runtime
 * - AccessorClass: A dynamically generated class with all properties defined
 *
 * Supports both:
 * - New flat mode configuration (recommended)
 * - Legacy source/match/cases structure (deprecated)
 *
 * Supports three feature types:
 * - Static (Model reference, always active)
 * - Dynamic (Model.active(boolean), manual control)
 * - Reactive (Model.active(store), external control)
 *
 * @param config - The model configuration to analyze
 * @returns A ModelDescriptor containing offset information and the AccessorClass
 */
export function analyzeModel(config: ModelConfig<any, any, any, any, any>): ModelDescriptor {
  // We start offset at 1 to ensure every model instance has a unique base offset
  // for region tracking (CONTROLLERS/MANAGERS maps), even if it has no properties.
  let offset = 1;
  const props: Record<string, any> = {};
  const features: Record<string, any> = {};
  const modes: Record<string, any> = {};
  const modeManagers: ModeManagerMetadata[] = [];
  const featureManagers: FeatureManagerMetadata[] = [];
  const injectConfigs: InjectConfig[] = [];
  let hasLegacyModes = false;

  // Analyze deps - calculate offsets (must be included in total size)
  if (config.deps) {
    for (const key in config.deps) {
      const def = config.deps[key];
      if (!def || typeof def !== 'object') {
        throw new Error(
          `[Apex] Invalid dep definition for '${key}'. Expected a Definition object.`,
        );
      }
      props[key] = {
        kind: def.kind,
        offset: offset++,
        initial: (def as any).default ?? (def as any).value,
        isDep: true,
        optional: (def as any).optional || false,
        direction: (def as any).direction,
      };
    }
  }

  // Analyze API - calculate offsets and store initial values
  const api = config.api || (config as any).props;
  if (api) {
    for (const key in api) {
      if (props[key]) {
        // If already defined in deps, skip but we might want to validate consistency
        continue;
      }
      const def = api[key];
      if (!def || typeof def !== 'object') {
        throw new Error(
          `[Apex] Invalid API definition for '${key}'. Expected a Definition object.`,
        );
      }
      props[key] = {
        kind: def.kind,
        offset: offset++,
        initial: (def as any).default ?? (def as any).value,
        isDep: false, // API properties are not dependencies
        optional: (def as any).optional || false,
        direction: (def as any).direction,
      };
    }
  }

  // Analyze features - calculate offsets and recursively analyze nested models
  // Also generate manager metadata for dynamic/reactive features
  if (config.features) {
    for (const key in config.features) {
      const featureDef = config.features[key];
      const {
        features: feat,
        newOffset,
        managerMetadata,
      } = analyzeFeature(key, featureDef, offset);
      Object.assign(features, feat);
      offset = newOffset;
      if (managerMetadata) {
        featureManagers.push(managerMetadata);
      }
    }
  }

  // Analyze modes - calculate offsets for each mode group case
  // Support both flat mode configuration and legacy structure
  if (config.modes) {
    for (const groupName in config.modes) {
      const modeGroup = config.modes[groupName];
      const result = analyzeModeGroup(groupName, modeGroup, offset);
      Object.assign(modes, result.modes);
      offset = result.newOffset;
      if (result.managerMetadata) {
        modeManagers.push(result.managerMetadata);
      }
      injectConfigs.push(...result.injectConfigs);
      if (result.hasLegacyModes) {
        hasLegacyModes = true;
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

  // Define mode manager API accessors on the prototype (via 'modes' property)
  const modeDescriptors = modeManagers.map((m) => ({
    groupName: m.groupName,
    cases: m.cases,
  }));

  defineModeManagers(ModelAccessor.prototype, modeDescriptors);

  // Define feature manager API accessors on the prototype (via 'features' property)
  const featureDescriptors = featureManagers.map((f) => ({
    key: f.key,
    type: f.type,
  }));

  defineFeatureManagers(ModelAccessor.prototype, featureDescriptors);

  // Define the root managers accessor for convenient access to all managers
  defineManagersRoot(ModelAccessor.prototype, modeDescriptors, featureDescriptors);

  return {
    props,
    features,
    modes,
    totalSize: offset,
    AccessorClass: ModelAccessor as any,
    modeManagers,
    featureManagers,
    injectConfigs,
    hasLegacyModes,
  };
}
