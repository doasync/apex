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
        
        // APEX 3.1: Track deferred unions
        if (def.deferred === true) {
          deferredKeys.push(key);
          propDesc.deferred = true;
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
        
        // APEX 3.1: Track deferred groups
        if (def.deferred === true) {
          deferredKeys.push(key);
          propDesc.deferred = true;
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
