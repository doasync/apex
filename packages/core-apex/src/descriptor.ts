import type {
  ModelConfig,
  ModelDescriptor,
  UnionDefinition,
  GroupDefinition,
  UnitKind,
} from './types';
import {
  GeneratedAccessor,
  defineProp,
  defineModel,
  defineUnion,
  defineGroup,
  defineManagersRoot,
} from './accessor';

/**
 * Helper function to check if a definition is a model reference.
 */
function isModelReference(def: unknown): def is { $descriptor?: any; _config?: any } {
  return (
    typeof def === 'object' &&
    def !== null &&
    ('$descriptor' in def || '_config' in def)
  );
}

/**
 * APEX 3.2: Check if a model has required (non-optional) dependencies.
 */
function hasRequiredDeps(model: { _config?: any }): boolean {
  const config = model._config || {};
  if (!config.deps) return false;
  
  return Object.keys(config.deps).some(key => {
    const dep = config.deps[key];
    // A dependency is required if it's not explicitly marked as optional
    return !(dep?.optional === true);
  });
}

/**
 * APEX 3.2: Check if a union has any variant with required dependencies.
 */
function unionHasVariantWithDeps(union: UnionDefinition): boolean {
  for (const vKey in union.variants) {
    const vModel = union.variants[vKey];
    if (hasRequiredDeps(vModel)) {
      return true;
    }
  }
  return false;
}

/**
 * APEX 3.2: Check if a group has any member with required dependencies.
 */
function groupHasMemberWithDeps(group: GroupDefinition): boolean {
  for (const mKey in group.members) {
    const mModel = group.members[mKey];
    if (hasRequiredDeps(mModel)) {
      return true;
    }
  }
  return false;
}

/**
 * analyzeModel - Performs AOT (Ahead-Of-Time) analysis of a structural definition.
 * 
 * Supports Unified Structural Definition (Unions, Groups, Nested Models).
 * 
 * APEX 3.1: Now tracks deferred structural types (unions/groups marked with deferred: true)
 * that require creation in impl() and returning from the factory function.
 */
export function analyzeModel(config: ModelConfig<any, any, any> | UnionDefinition | GroupDefinition): ModelDescriptor {
  const safeConfig = (config as any) || {};
  
  // Handle root structural types by wrapping them
  if (typeof config === 'object' && config !== null && 'kind' in config) {
    if (config.kind === 'union' || config.kind === 'group') {
      return analyzeModel({ api: { __root: config as any } });
    }
  }

  let offset = 1;
  const props: Record<string, any> = {};
  const unionManagers: any[] = [];
  const groupManagers: any[] = [];
  const deferredKeys: string[] = [];

  // Analyze deps (Blueprints can declare requirements)
  if (safeConfig.deps) {
    for (const key in safeConfig.deps) {
      const def = safeConfig.deps[key];
      if (!def || typeof def !== 'object') {
        throw new Error(`[Apex] Invalid dep definition for '${key}'.`);
      }
      const isModel = isModelReference(def);
      props[key] = {
        kind: isModel ? 'model' : def.kind,
        offset: offset++,
        initial: isModel ? null : (def.initial ?? def.default ?? def.value),
        isDep: true,
        optional: def.optional || false,
        direction: isModel ? 'bi' : def.direction,
        model: isModel ? def : undefined,
      };
    }
  }

  // Analyze API (Structural composition)
  const api = safeConfig.api;
  if (api) {
    for (const key in api) {
      if (props[key]) continue;
      const def = api[key];
      if (!def || typeof def !== 'object') {
        throw new Error(`[Apex] Invalid API definition for '${key}'.`);
      }
      const isModel = isModelReference(def);
      const kind = isModel ? 'model' : (def.kind as UnitKind);
      
      const propDesc: any = {
        kind,
        offset,
        initial: isModel ? null : (def.initial ?? def.default ?? def.value),
        isDep: false,
        optional: def.optional || false,
        direction: (isModel || kind === 'union' || kind === 'group') ? 'bi' : def.direction,
      };
      
      props[key] = propDesc;
      offset++;

      if (kind === 'model') {
        const model = def;
        propDesc.model = model;
        const desc = model.$descriptor || analyzeModel(model._config);
        propDesc.offset = offset - 1; // Shell offset
        offset += desc.totalSize;
        
        // APEX 3.2: Check if model should be auto-deferred
        const modelConfig = model._config || {};
        const hasRequiredDependencies = hasRequiredDeps(model);
        
        // Model is deferred if:
        // 1. Explicitly deferred: true, OR
        // 2. Has required deps AND not explicitly deferred: false
        const isDeferred = modelConfig.deferred === true ||
          (hasRequiredDependencies && modelConfig.deferred !== false);
        
        if (isDeferred) {
          deferredKeys.push(key);
          propDesc.deferred = true;
          propDesc.hasRequiredDeps = hasRequiredDependencies;
        }
      }
      else if (kind === 'union') {
        propDesc.union = def;
        const variants: any = {};
        for (const vKey in def.variants) {
          const vModel = def.variants[vKey];
          const vDesc = vModel.$descriptor || analyzeModel(vModel._config);
          variants[vKey] = { offset, descriptor: vDesc };
          offset += vDesc.totalSize;
        }
        propDesc.variants = variants;
        unionManagers.push({ key, variants, initial: def.initial });
        
        // APEX 3.2: Check if union should be auto-deferred
        const anyVariantHasDeps = unionHasVariantWithDeps(def);
        
        // Union is deferred if:
        // 1. Explicitly deferred: true, OR
        // 2. Any variant has required deps AND not explicitly deferred: false
        const isUnionDeferred = def.deferred === true ||
          (anyVariantHasDeps && def.deferred !== false);
        
        if (isUnionDeferred) {
          deferredKeys.push(key);
          propDesc.deferred = true;
          propDesc.variantsNeedDeps = anyVariantHasDeps;
        }
      }
      else if (kind === 'group') {
        propDesc.group = def;
        const members: any = {};
        for (const mKey in def.members) {
          const mModel = def.members[mKey];
          const mDesc = mModel.$descriptor || analyzeModel(mModel._config);
          members[mKey] = { offset, descriptor: mDesc };
          offset += mDesc.totalSize;
        }
        propDesc.members = members;
        groupManagers.push({ key, members, initial: def.initial });
        
        // APEX 3.2: Check if group should be auto-deferred
        const anyMemberHasDeps = groupHasMemberWithDeps(def);
        
        // Group is deferred if:
        // 1. Explicitly deferred: true, OR
        // 2. Any member has required deps AND not explicitly deferred: false
        const isGroupDeferred = def.deferred === true ||
          (anyMemberHasDeps && def.deferred !== false);
        
        if (isGroupDeferred) {
          deferredKeys.push(key);
          propDesc.deferred = true;
          propDesc.membersNeedDeps = anyMemberHasDeps;
        }
      }
    }
  }

  class ModelAccessor extends GeneratedAccessor {}

  for (const key in props) {
    const prop = props[key];
    if (prop.kind === 'model') {
      defineModel(ModelAccessor.prototype, key, prop);
    } else if (prop.kind === 'union') {
      defineUnion(ModelAccessor.prototype, key, prop);
    } else if (prop.kind === 'group') {
      defineGroup(ModelAccessor.prototype, key, prop);
    } else {
      defineProp(ModelAccessor.prototype, key, prop);
    }
  }

  defineManagersRoot(ModelAccessor.prototype, [], []);

  return {
    props,
    totalSize: offset,
    AccessorClass: ModelAccessor,
    unionManagers,
    groupManagers,
    deferredKeys,
  };
}
