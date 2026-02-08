import {
  createStore,
  createEvent,
  createEffect,
  is,
  sample,
  combine,
  createNode,
  withRegion,
  type Store,
  type Event,
  type Effect,
  type Unit,
  type StoreWritable,
  type EventCallable,
} from 'effector';

import type {
  Model,
  AnyModel,
  PortDirection,
  ModelDescriptor,
  InferInstance,
  MappedModel,
  CreateOptions,
  UnionManagerMetadata,
  GroupManagerMetadata,
  UnionDefinition,
  GroupDefinition,
} from './types';
import {
  RAW_UNIT,
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  type InstancesCache,
  type ManagersCache,
  LifecycleCtrl,
  safeUnit,
  setConstructionDepth,
  getConstructionDepth,
  getExecutingCtrl,
  CONTROLLERS as CONTROLLERS_SYM,
  RuntimePanic,
  UNREACHABLE,
  _INTERNALS,
  guardStore,
  guardAction,
  guardEvent,
  guardEffect,
} from './lifecycle';

import { createNoopUnit } from './noop';
import { analyzeModel } from './descriptor';

interface MaterializationContext {
  memory: any[];
  instancesCache: InstancesCache;
  controllersCache: Map<number, any>;
  managersCache: ManagersCache;
  parentOffset: number;
  rootController: any;
  injectModeDependenciesInstance?: any;
  config: any; // Track the create config to identify shared deps
  overrideInitials: Record<string, any>; // Track initial overrides for unions/groups
}

interface MaterializedModel {
  instance: any;
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * Factory - Apex 3.0 Factory class for model instantiation and materialization.
 */
export class Factory {
  private queue: LifecycleCtrl[] = [];
  private isDraining = false;

  constructor() {
    _INTERNALS.enqueueHandler = (ctrl: any) => this.enqueueEnable(ctrl);
    _INTERNALS.drainHandler = () => this.drainQueue();
  }

  create<T1 = any, M extends AnyModel = AnyModel, T2 = any, T3 = any>(
    modelOrConfig: M | CreateOptions<M>,
    options?: Omit<CreateOptions<M>, 'model'>,
  ): InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>> {
    let modelDef: M;
    let finalOptions: any;

    if (
      typeof modelOrConfig === 'object' &&
      modelOrConfig !== null &&
      'model' in modelOrConfig &&
      !('$descriptor' in modelOrConfig)
    ) {
      modelDef = modelOrConfig.model;
      finalOptions = modelOrConfig;
    } else {
      modelDef = modelOrConfig as M;
      finalOptions = options || {};
    }

    // Support deprecated isActive parameter for backward compatibility
    // if options contains isActive, use it
    // Apex 2.0 allowed second arg { isActive: false }
    const isActiveLegacy = (options as any)?.isActive;

    // Check if modelDef is a UnionDefinition or GroupDefinition (direct structural type creation)
    // These don't have $descriptor, they have 'kind' property
    const isUnionDefinition = (def: any): def is UnionDefinition =>
      def && typeof def === 'object' && 'kind' in def && def.kind === 'union';
    const isGroupDefinition = (def: any): def is GroupDefinition =>
      def && typeof def === 'object' && 'kind' in def && def.kind === 'group';

    // Handle direct UnionDefinition or GroupDefinition creation
    // Wrap them in a synthetic model config to leverage existing materialization logic
    if (isUnionDefinition(modelDef) || isGroupDefinition(modelDef)) {
      return this.createStructuralType(
        modelDef as UnionDefinition | GroupDefinition,
        finalOptions,
      ) as InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>>;
    }

    const desc = (modelDef as any).$descriptor;

    // Allocate memory
    const mem = new Array(desc.totalSize);
    // @ts-ignore
    mem[INSTANCES] = new Map() as InstancesCache;
    // @ts-ignore
    mem[CONTROLLERS] = new Map<number, any>();
    // @ts-ignore
    mem[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Root controller
    let shouldActivate = finalOptions?.isActive !== false;
    // Legacy override
    if (isActiveLegacy !== undefined) shouldActivate = isActiveLegacy;

    const rootCtrl = new LifecycleCtrl('root', shouldActivate);
    rootCtrl.isRoot = true;
    // @ts-ignore
    mem[CONTROLLERS].set(0, rootCtrl);

    const parentExecutingCtrl = getExecutingCtrl();
    if (parentExecutingCtrl) {
      parentExecutingCtrl.addChild(rootCtrl);
    }

    const ctx: MaterializationContext = {
      memory: mem,
      // @ts-ignore
      instancesCache: mem[INSTANCES],
      // @ts-ignore
      controllersCache: mem[CONTROLLERS],
      // @ts-ignore
      managersCache: mem[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
      config: finalOptions,
      // Track union/group initial overrides for materialization
      overrideInitials: finalOptions.initial !== undefined ? finalOptions.initial : {},
    };

    const materialized = this.materializeModel(modelDef, ctx, 0, rootCtrl);

    // Identity sharing (Apex 3.0 Advanced Injection)
    this.injectDependenciesRecursive(materialized, finalOptions, desc, ctx, null);

    // Wire impl logic recursively - sets up implFn for all controllers
    this.wireImplRecursive(modelDef, materialized.instance, 0, ctx);

    // Resolve structural initials (Unions/Groups) AFTER wiring impl
    // This ensures implFn is set before we try to activate controllers
    this.resolveStructuralInitials(materialized, finalOptions.initial, ctx);

    if (shouldActivate) {
      rootCtrl.engineEnable(true);
    }

    return materialized.instance;
  }

  private resolveStructuralInitials(
    target: MaterializedModel,
    initial: any,
    ctx: MaterializationContext,
  ): void {
    const desc = target.descriptor;

    for (const unionManager of desc.unionManagers) {
      const managerApi = ctx.managersCache.get(target.offset)?.modes?.[unionManager.key];
      if (managerApi) {
        const initialVariant =
          typeof initial === 'string'
            ? initial
            : initial?.[unionManager.key];
        // Only update if we have a specific initial value to set
        if (initialVariant !== undefined && initialVariant !== managerApi.$current.getState()) {
          managerApi.set(initialVariant);
        }
      }
    }

    for (const groupManager of desc.groupManagers) {
      const managerApi = ctx.managersCache.get(target.offset)?.features?.[groupManager.key];
      if (managerApi) {
        const initialMembers =
          typeof initial === 'object' && initial !== null && !Array.isArray(initial)
            ? initial[groupManager.key]
            : Array.isArray(initial)
              ? initial
              : undefined;
        // Only update if we have a specific initial value to set
        if (initialMembers !== undefined) {
          const currentSet = managerApi.$current.getState();
          const targetSet = Array.isArray(initialMembers)
            ? new Set(initialMembers)
            : initialMembers === true
              ? new Set(Object.keys(groupManager.members))
              : initialMembers === false
                ? new Set<string>()
                : new Set<string>();
          
          // Compare Sets properly to determine if we need to update
          const needsUpdate =
            targetSet.size !== currentSet.size ||
            ![...targetSet].every(key => currentSet.has(key));
          
          if (needsUpdate) {
            if (Array.isArray(initialMembers)) {
              for (const key of initialMembers) managerApi.enable(key);
            } else if (initialMembers === true) {
              managerApi.all(true);
            } else if (initialMembers === false) {
              managerApi.all(false);
            }
          }
        }
      }
    }
  }

  private injectDependenciesRecursive(
    target: MaterializedModel,
    config: any,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
    childKey: string | null,
    parentInfo?: { memory: any[]; offset: number; descriptor: ModelDescriptor },
  ): void {
    // 1. Resolve and inject into units
    for (const key in descriptor.props) {
      const prop = descriptor.props[key];
      if (prop.isDep) {
        const injected = this.resolveDependency(
          key,
          childKey,
          config,
          parentInfo?.memory,
          parentInfo?.offset,
          parentInfo?.descriptor,
        );
        if (injected !== undefined) {
          const offset = target.offset + prop.offset;
          
          if (prop.kind === 'store' || prop.kind === 'storeWritable') {
            if (is.unit(injected)) {
                // For injected units, use them directly without wrapping
                // The lifecycle is managed by the variant's controller, not the dep itself
                // Extract RAW_UNIT recursively to bypass parent's guardStore (UNREACHABLE)
                // RAW_UNIT may be nested: proxy -> guarded store -> actual store
                let rawUnit = injected;
                let depth = 0;
                while (rawUnit && (rawUnit as any)[RAW_UNIT] && depth < 10) {
                  rawUnit = (rawUnit as any)[RAW_UNIT];
                  depth++;
                }
                ctx.memory[offset] = rawUnit;
            } else {
              // Create a new store with the injected value
              const ctrl = ctx.controllersCache.get(target.offset);
              const rawStore = createStore(injected, {
                name: key,
                sid: `apex:dep:${target.offset}:${key}`,
              });
              const proxy = safeUnit(rawStore, ctrl, prop.direction === 'bi');
              (proxy as any)[RAW_UNIT] = rawStore;
              ctx.memory[offset] = proxy;
            }
          } else {
            ctx.memory[offset] = injected;
          }
        }
      }
    }

    // Build parent info for children (this model becomes their parent)
    const currentParentInfo = { memory: ctx.memory, offset: target.offset, descriptor };

    // 2. Recurse into Child Models (Static Features)
    for (const key in descriptor.props) {
      const prop = descriptor.props[key];
      if (prop.kind === 'model' && prop.model) {
        const childOffset = target.offset + prop.offset;
        const childInstance = ctx.memory[childOffset];
        const childDesc = (prop.model as any).$descriptor;
        this.injectDependenciesRecursive(
          { instance: childInstance, offset: childOffset, descriptor: childDesc },
          config,
          childDesc,
          ctx,
          key,
          currentParentInfo,
        );
      }
    }

    // 3. Recurse into Union Variants
    for (const manager of descriptor.unionManagers) {
      // Build the path prefix for nested deps resolution
      // e.g., if childKey is "u", then variant path is "u.variantKey"
      const pathPrefix = childKey ? `${childKey}.` : '';
      
      for (const vKey in manager.variants) {
        const variant = manager.variants[vKey];
        const vOffset = target.offset + variant.offset;
        const vInstance = ctx.memory[vOffset];
        // Use full path for nested deps: "parent.child.variant"
        const variantPath = `${pathPrefix}${vKey}`;
        this.injectDependenciesRecursive(
          { instance: vInstance, offset: vOffset, descriptor: variant.descriptor },
          config,
          variant.descriptor,
          ctx,
          variantPath,
          currentParentInfo,
        );
      }
    }

    // 4. Recurse into Group Members
    for (const manager of descriptor.groupManagers) {
      // Build the path prefix for nested deps resolution
      const pathPrefix = childKey ? `${childKey}.` : '';
      
      for (const mKey in manager.members) {
        const member = manager.members[mKey];
        const mOffset = target.offset + member.offset;
        const mInstance = ctx.memory[mOffset];
        // Use full path for nested deps: "parent.child.member"
        const memberPath = `${pathPrefix}${mKey}`;
        this.injectDependenciesRecursive(
          { instance: mInstance, offset: mOffset, descriptor: member.descriptor },
          config,
          member.descriptor,
          ctx,
          memberPath,
          currentParentInfo,
        );
      }
    }
  }

  private resolveDependency(
    reqName: string,
    childKey: string | null,
    config: any,
    parentMemory?: any[],
    parentOffset?: number,
    parentDescriptor?: ModelDescriptor,
  ): any {
    // Handle nested path like "u.deep.$value" or "parent.child.variant"
    if (childKey) {
      const keys = childKey.split('.');
      let current = config.deps;
      
      // Navigate through the path: deps[key1][key2]...[reqName]
      for (const key of keys) {
        if (current && typeof current === 'object' && key in current) {
          current = current[key];
        } else {
          current = undefined;
          break;
        }
      }
      
      // If we found the specific dep at the nested path, return it
      if (current && typeof current === 'object' && reqName in current) {
        return current[reqName];
      }
    }
    
    // Fallback to flat resolution for backward compatibility
    if (childKey && config.deps?.[childKey]?.[reqName]) return config.deps[childKey][reqName];
    if (config.deps?.[reqName]) return config.deps[reqName];
    if (config.sharedDeps?.[reqName]) return config.sharedDeps[reqName];
    if (config.props?.[reqName]) return config.props[reqName];
    
    // Auto-resolve from parent's API stores if name matches
    if (parentDescriptor && parentMemory && parentOffset !== undefined) {
      const parentProp = parentDescriptor.props[reqName];
      if (parentProp && !parentProp.isDep && (parentProp.kind === 'store' || parentProp.kind === 'storeWritable')) {
        return parentMemory[parentOffset + parentProp.offset];
      }
    }
    
    return undefined;
  }

  private enqueueEnable(ctrl: LifecycleCtrl) {
    this.queue.push(ctrl);
    this.drainQueue();
  }

  private drainQueue() {
    if (this.isDraining) return;
    if (_INTERNALS.isQueueProcessing) return;

    this.isDraining = true;
    try {
      while (this.queue.length > 0) {
        const ctrl = this.queue.shift();
        if (ctrl) ctrl.engineEnable();
      }
    } finally {
      this.isDraining = false;
    }
  }

  private materializeModel(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): MaterializedModel {
    const desc = (modelDef as any).$descriptor;
    ctrl.descriptor = desc;
    ctx.controllersCache.set(offset, ctrl);

    this.materializeApi(modelDef, ctx, offset, ctrl);

    const instance = new desc.AccessorClass(ctx.memory, offset, ctrl);

    return {
      instance,
      offset,
      descriptor: desc,
    };
  }

  private wireImplRecursive(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = (modelDef as any).$descriptor;

    // Post-order traversal (Bottom-up wiring)
    // We recurse into children FIRST, so that their implFns are attached
    // BEFORE the parent attempts to enable them during its Initial Sweep.

    for (const key in desc.props) {
      const propDef = desc.props[key];
      if (propDef.kind === 'model' && propDef.model) {
        const nestedOffset = offset + propDef.offset;
        const nestedInstance = ctx.memory[nestedOffset];
        if (nestedInstance) {
          this.wireImplRecursive(propDef.model, nestedInstance, nestedOffset, ctx);
        }
      }
    }

    for (const manager of desc.unionManagers) {
      const unionDef = (desc.props[manager.key] as any).union;
      for (const vKey in manager.variants) {
        const variant = manager.variants[vKey];
        const vOffset = offset + variant.offset;
        const vInstance = ctx.memory[vOffset];
        const vModelDef = unionDef.variants[vKey];
        if (vInstance && vModelDef) {
          this.wireImplRecursive(vModelDef, vInstance, vOffset, ctx);
        }
      }
    }

    for (const manager of desc.groupManagers) {
      const groupDef = (desc.props[manager.key] as any).group;
      for (const mKey in manager.members) {
        const member = manager.members[mKey];
        const mOffset = offset + member.offset;
        const mInstance = ctx.memory[mOffset];
        const mModelDef = groupDef.members[mKey];
        if (mInstance && mModelDef) {
          this.wireImplRecursive(mModelDef, mInstance, mOffset, ctx);
        }
      }
    }

    // Now wire self (Parent), which triggers the Initial Sweep of children
    this.wireImpl(modelDef, instance, offset, ctx);
  }

  private materializeApi(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = (modelDef as any).$descriptor;
    for (const key in desc.props) {
      const propDef = desc.props[key];
      const absOffset = offset + propDef.offset;

      if (propDef.kind === 'model' && propDef.model) {
        const nestedModel = propDef.model;
        const nestedDesc = (nestedModel as any).$descriptor;
        
        // APEX 3.2: Handle auto-deferred models
        if (propDef.deferred === true) {
          if (propDef.hasRequiredDeps) {
            // Create "dumb shell" - units exist but impl not wired (deferred: false behavior)
            // This allows accessing units but impl runs only when deps are injected
            const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, false); // Start disabled
            nestedCtrl.needsDeps = true; // Mark as needing deps for activation
            ctrl.addChild(nestedCtrl);
            
            this.materializeModel(nestedModel, ctx, absOffset, nestedCtrl);
            const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, absOffset, nestedCtrl);
            ctx.memory[absOffset] = nestedInstance;
            
            // Skip wiring impl for now - it will be wired when deps are injected
            continue;
          } else {
            // Explicitly deferred but no required deps - skip entirely (must be created in impl)
            continue;
          }
        }
        
        const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, ctrl.isActive);
        ctrl.addChild(nestedCtrl);

        this.materializeModel(nestedModel, ctx, absOffset, nestedCtrl);
        const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, absOffset, nestedCtrl);
        ctx.memory[absOffset] = nestedInstance;
      } else if (propDef.kind === 'union' && propDef.union) {
        // APEX 3.1: Skip deferred unions - they must be created in impl via create()
        if (propDef.deferred === true) {
          // APEX 3.2: If union has variants that need deps, create a dumb shell
          if (propDef.variantsNeedDeps) {
            // Create dumb shell - variants exist but impl not fully wired
            this.materializeUnion(key, propDef.union, offset, ctx, ctrl, true); // true = shell mode
          }
          continue;
        }
        this.materializeUnion(key, propDef.union, offset, ctx, ctrl);
      } else if (propDef.kind === 'group' && propDef.group) {
        // APEX 3.1: Skip deferred groups - they must be created in impl via create()
        if (propDef.deferred === true) {
          // APEX 3.2: If group has members that need deps, create a dumb shell
          if (propDef.membersNeedDeps) {
            // Create dumb shell - members exist but impl not fully wired
            this.materializeGroup(key, propDef.group, offset, ctx, ctrl, true); // true = shell mode
          }
          continue;
        }
        this.materializeGroup(key, propDef.group, offset, ctx, ctrl);
      } else {
        this.createPrimitiveUnit(propDef, absOffset, ctx, ctrl);
      }
    }
  }

  private materializeUnion(
    key: string,
    union: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
    shellMode: boolean = false,
  ): void {
    const modelDesc = ctrl.descriptor as ModelDescriptor;
    const managerMeta = modelDesc.unionManagers.find((m) => m.key === key)!;
    const controllers = (ctx.memory as any)[CONTROLLERS_SYM];
    
    // Use override initial if provided, otherwise fall back to meta.initial
    const overrideInitial = ctx.overrideInitials?.[key];
    const effectiveInitial = overrideInitial !== undefined
      ? overrideInitial
      : managerMeta.initial;

    for (const vKey in managerMeta.variants) {
      const variant = managerMeta.variants[vKey];
      const vOffset = offset + variant.offset;
      // Initialize controller with correct active state
      // This ensures $active store starts with correct value
      const isActive = vKey === effectiveInitial;
      const vCtrl = new LifecycleCtrl(`${ctrl.name}.${key}.${vKey}`, isActive);
      controllers.set(vOffset, vCtrl);

      const vModel = union.variants[vKey];
      
      // APEX 3.2: In shell mode, check if variant needs deps
      if (shellMode) {
        const vConfig = vModel._config || {};
        const hasDeps = vConfig.deps && Object.keys(vConfig.deps).some((k: string) => !vConfig.deps[k]?.optional);
        if (hasDeps) {
          vCtrl.needsDeps = true; // Mark as needing deps
          // Start disabled - will be activated when deps are injected
          vCtrl.isActive = false;
        }
      }
      
      this.materializeModel(vModel, ctx, vOffset, vCtrl);
      const vInstance = new variant.descriptor.AccessorClass(ctx.memory, vOffset, vCtrl);
      ctx.memory[vOffset] = vInstance;

      // Add variant as child to parent controller
      // For initially active variants, use autoEnable=true so they're enabled when parent is enabled
      // For inactive variants, use autoEnable=false to match the initial state
      // Note: All variants need to be enabled at least once to run their impl functions
      // This is a design choice - we enable all variants to support shared deps
      // BUT: We need the union manager to control which variant is actually active
      // The union manager's sample connections will disable the inactive ones
      ctrl.addChild(vCtrl, false);
    }
  }

  private materializeGroup(
    key: string,
    group: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
    shellMode: boolean = false,
  ): void {
    const modelDesc = ctrl.descriptor as ModelDescriptor;
    const managerMeta = modelDesc.groupManagers.find((m) => m.key === key)!;
    const controllers = (ctx.memory as any)[CONTROLLERS_SYM];
    
    // Use override initial if provided, otherwise fall back to meta.initial
    let overrideInitial = ctx.overrideInitials?.[key];
    
    // Support direct form for single group: initial: ['A', 'B'] instead of { u: ['A', 'B'] }
    if (overrideInitial === undefined && ctx.overrideInitials && Array.isArray(ctx.overrideInitials)) {
      overrideInitial = ctx.overrideInitials;
    }
    
    // Support direct form for null: initial: null instead of { u: null }
    if (overrideInitial === undefined && ctx.overrideInitials === null) {
      overrideInitial = null;
    }
    
    const effectiveInitial = overrideInitial !== undefined
      ? overrideInitial
      : managerMeta.initial;
    
    // Convert effectiveInitial to Set for easy checking
    const effectiveInitialSet = Array.isArray(effectiveInitial)
      ? new Set(effectiveInitial)
      : effectiveInitial === true
        ? new Set(Object.keys(managerMeta.members))
        : effectiveInitial === false || effectiveInitial === null
          ? new Set<string>()
          : new Set<string>();

    for (const mKey in managerMeta.members) {
      const member = managerMeta.members[mKey];
      const mOffset = offset + member.offset;
      // Initialize controller with correct active state
      // This ensures $active store starts with correct value
      const isActive = effectiveInitialSet.has(mKey);
      const mCtrl = new LifecycleCtrl(`${ctrl.name}.${key}.${mKey}`, isActive);
      controllers.set(mOffset, mCtrl);

      const mModel = group.members[mKey];
      
      // APEX 3.2: In shell mode, check if member needs deps
      if (shellMode) {
        const mConfig = mModel._config || {};
        const hasDeps = mConfig.deps && Object.keys(mConfig.deps).some((k: string) => !mConfig.deps[k]?.optional);
        if (hasDeps) {
          mCtrl.needsDeps = true; // Mark as needing deps
          // Start disabled - will be activated when deps are injected
          mCtrl.isActive = false;
        }
      }
      
      this.materializeModel(mModel, ctx, mOffset, mCtrl);
      const mInstance = new member.descriptor.AccessorClass(ctx.memory, mOffset, mCtrl);
      ctx.memory[mOffset] = mInstance;

      // Add member as child to parent controller
      // For initially active members, use autoEnable=true so they're enabled when parent is enabled
      // For inactive members, use autoEnable=false to match the initial state
      // Note: All members need to be enabled at least once to run their impl functions
      // This is a design choice - we enable all members to support shared deps
      ctrl.addChild(mCtrl, false);
    }
    
    // Store effectiveInitial for createGroupManager to use
    // This ensures the Initial Sweep uses the same initial state as materialization
    if (!ctx.managersCache.has(offset)) {
      ctx.managersCache.set(offset, {});
    }
    const existingApis = ctx.managersCache.get(offset)!;
    console.log('[materializeGroup] Storing at offset:', offset, 'key:', key, 'effectiveInitial:', effectiveInitial);
    ctx.managersCache.set(offset, {
      ...existingApis,
      _effectiveGroupInitials: {
        ...(existingApis._effectiveGroupInitials || {}),
        [key]: effectiveInitial,
      },
    });
  }

  private wireImpl(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = (modelDef as any).$descriptor;
    const config = (modelDef as any)._config;
    if (!config) return;

    try {
      setConstructionDepth(1);
      const managerApis: any = { api: {} };

      // Initialize if not present (crucial for recursive post-order traversal)
      if (!ctx.managersCache.has(offset)) {
        ctx.managersCache.set(offset, {});
      }
      const existingApis = ctx.managersCache.get(offset)!;
      // Merge with existing (if any)
      managerApis.modes = { ...(existingApis.modes || {}) };
      managerApis.features = { ...(existingApis.features || {}) };

      for (const meta of desc.unionManagers) {
        // APEX 3.1: Skip deferred unions - they are created in impl via create()
        const propDef = desc.props[meta.key];
        if (propDef?.deferred === true) {
          continue;
        }
        managerApis.modes[meta.key] = this.createUnionManager(
          meta,
          offset,
          ctx,
          instance.ctrl,
        );
      }

      for (const meta of desc.groupManagers) {
        // APEX 3.1: Skip deferred groups - they are created in impl via create()
        const propDef = desc.props[meta.key];
        if (propDef?.deferred === true) {
          continue;
        }
        managerApis.features[meta.key] = this.createGroupManager(
          meta,
          offset,
          ctx,
          instance.ctrl,
        );
      }

      ctx.managersCache.set(offset, managerApis);

      const depsObj: any = {};
      // Include both instance-specific deps and sharedDeps
      const allDeps = { ...config.deps, ...config.sharedDeps };
      // Track which deps are shared
      const sharedDepsSet = new Set(config.sharedDeps ? Object.keys(config.sharedDeps) : []);
      if (allDeps) {
        for (const key in allDeps) {
          const unit = instance[key];
          // Unwrap safeUnit proxy for Effector internal compatibility
          depsObj[key] = unit?.[RAW_UNIT] || unit;
        }
      }

      const apiObj: any = {};
      // APEX 3.1: Filter out deferred structural types from api parameter
      // Deferred types must be created via create() and returned from impl
      const deferredKeys = desc.deferredKeys || [];
      if (config.api) {
        for (const key in config.api) {
          // Skip deferred structural types - they are NOT available in impl's api
          if (deferredKeys.includes(key)) continue;
          const unit = instance[key];
          apiObj[key] = unit?.[RAW_UNIT] || unit;
        }
      }

      // Create mounted event once, outside implFn so it persists across re-enables
      const mounted = createEvent<void>();

      // APEX 3.1: Create factory function for structural types
      const createFactory = (structuralDef: any) => {
        if (!structuralDef || typeof structuralDef !== 'object') {
          throw new Error('[Apex] create() expects a union, group, or model definition');
        }

        // Handle union/group creation via createStructuralType
        if (structuralDef.kind === 'union' || structuralDef.kind === 'group') {
          return this.createStructuralType(
            structuralDef,
            { isActive: false } // Start inactive, will be enabled by impl
          );
        }

        // Handle model creation via the public create function
        if (structuralDef._config) {
          return this.create({
            model: structuralDef,
            isActive: false,
          });
        }

        throw new Error('[Apex] create() expects a valid union, group, or model definition');
      };

      const context = {
        deps: depsObj,
        api: apiObj,
        __: {
          $active: instance.ctrl.isActiveStore,
          enable: instance.ctrl.enable,
          disable: instance.ctrl.disable,
          toggle: instance.ctrl.toggle,
        },
        mounted,
        create: createFactory,
      };

      // Note: Shared deps connections are automatically scoped by withRegion(scope)
      // in engineEnable. When a variant is disabled, clearNode(scope) removes all
      // connections created during impl execution.

      const implFn = () => {
        const res = config.impl ? config.impl(context) : undefined;
        mounted();

        if (typeof res === 'function') {
          instance.ctrl.registerCleanup(res);
        } else if (res && typeof res === 'object' && !('__LOCK__' in res)) {
          if (typeof res.cleanup === 'function') instance.ctrl.registerCleanup(res.cleanup);
          if (typeof res.destroy === 'function') instance.ctrl.registerCleanup(res.destroy);

          // Validate returned keys against api definition
          // Only keys defined in api OR reserved cleanup/destroy keys are allowed
          const apiKeys = Object.keys(config.api || {});
          const reservedKeys = ['cleanup', 'destroy'];
          const allowedReturnKeys = [...apiKeys, ...reservedKeys];

          for (const key in res) {
            // Skip reserved lifecycle keys
            if (reservedKeys.includes(key)) continue;

            // Check if key is defined in api
            if (!apiKeys.includes(key)) {
              throw new Error(
                `[Apex] Invalid return from impl: key '${key}' is not defined in the model's api. ` +
                `Only keys defined in 'api' can be returned from impl(). ` +
                `Defined keys: [${apiKeys.join(', ') || 'none'}]`
              );
            }

            const val = res[key];
            const allocated = instance[key];
            const propDef = desc.props[key];

            // Handle union returned from impl - wire it to the API property
            if (propDef && propDef.kind === 'union' && val) {
              // Store the returned union instance so API accessor returns it
              Object.defineProperty(instance, key, {
                get() {
                  return val;
                },
                enumerable: true,
                configurable: true,
              });
              continue;
            }

            // Skip group properties - they are accessors that shouldn't be overwritten
            if (propDef && propDef.kind === 'group') {
              continue;
            }

            if (propDef && allocated && val && allocated !== val) {
              const isStore = propDef.kind === 'store' || propDef.kind === 'storeWritable';
              const isEvent =
                propDef.kind === 'event' ||
                propDef.kind === 'eventCallable' ||
                propDef.kind === 'action';

              if (isStore && is.store(val) && is.store(allocated)) {
                sample({
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || (allocated as any),
                } as any);
              } else if (isEvent && is.event(val) && is.event(allocated)) {
                sample({
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || (allocated as any),
                } as any);
              }
            }

            Object.defineProperty(instance, key, {
              value: val,
              enumerable: true,
              configurable: true,
              writable: true,
            });
            if (propDef) ctx.memory[offset + propDef.offset] = val;
          }
        }
      };

      instance.ctrl.attachImpl(
        implFn,
        { deps: depsObj },
        ctx.memory,
        offset,
        desc,
        ctx.managersCache,
        sharedDepsSet,
      );

      // Set mounted callback on controller so it's called on every enable
      instance.ctrl.mounted = () => mounted();
    } finally {
      setConstructionDepth(0);
    }
  }

  private createUnionManager(
    meta: UnionManagerMetadata,
    offset: number,
    ctx: MaterializationContext,
    ownerCtrl: LifecycleCtrl,
  ): any {
    const setMode = createEvent<string | null>();
    // Get the initial variant that was already used in materializeUnion
    // Handle both object form { u: 'A' } and primitive form 'A' (for single union)
    let initialOverride = ctx.overrideInitials?.[meta.key];
    // If overrideInitials is a primitive (not an object), use it directly for single unions
    if (initialOverride === undefined && ctx.overrideInitials && typeof ctx.overrideInitials !== 'object') {
      initialOverride = ctx.overrideInitials;
    }
    const initialVariant = initialOverride !== undefined
      ? initialOverride
      : meta.initial === undefined ? null : meta.initial;
    const $current = createStore<string | null>(initialVariant, {
      sid: `apex:union:${offset}:${meta.key}:$current`,
    });

    // Initial Sweep: Enable all variants once to run their impl and set up connections.
    // This ensures that shared dependencies connections are created in sharedScope.
    // We do this BEFORE setting up the switcher logic to avoid race conditions.
    const controllersMap = (ctx.memory as any)[CONTROLLERS_SYM];
    for (const vKey in meta.variants) {
      const variant = meta.variants[vKey];
      const vCtrl = controllersMap.get(offset + variant.offset) as LifecycleCtrl;
      vCtrl.engineEnable(true);
    }

    // Now disable all except the initial one.
    // This ensures that only the intended initial variant is active.
    for (const vKey in meta.variants) {
      if (vKey !== initialVariant) {
        const variant = meta.variants[vKey];
        const vCtrl = controllersMap.get(offset + variant.offset) as LifecycleCtrl;
        vCtrl.engineDisable();
      }
    }

    for (const vKey in meta.variants) {
      const variant = meta.variants[vKey];
      const vCtrl = controllersMap.get(offset + variant.offset) as LifecycleCtrl;

      console.log('[createUnionManager] Setting up samples for variant:', vKey, 'ctrl:', vCtrl.name);

      // Watch the enable/disable events
      vCtrl.enable.watch(() => console.log('[vCtrl.enable WATCH]', vKey, 'enabled'));
      vCtrl.disable.watch(() => console.log('[vCtrl.disable WATCH]', vKey, 'disabled'));

      sample({
        clock: setMode,
        filter: (next) => {
          const result = next === vKey;
          console.log('[union sample] enable filter:', next, '===', vKey, '?', result);
          return result;
        },
        target: vCtrl.enable,
      });
      sample({
        clock: setMode,
        filter: (next) => {
          const result = next !== vKey;
          console.log('[union sample] disable filter:', next, '!==', vKey, '?', result);
          return result;
        },
        target: vCtrl.disable,
      });

      sample({
        clock: vCtrl.isActiveStore,
        filter: (active) => active,
        fn: () => vKey,
        target: $current,
      });
    }

    sample({ clock: setMode, target: $current });
    sample({ clock: ownerCtrl.disable, fn: () => null, target: setMode });

    return { $current, set: setMode };
  }

  private createGroupManager(
    meta: GroupManagerMetadata,
    offset: number,
    ctx: MaterializationContext,
    ownerCtrl: LifecycleCtrl,
  ): any {
    // Get the effective initial from the cache (set by materializeGroup)
    // This ensures we use the same initial state that was used during materialization
    const cachedApis = ctx.managersCache.get(offset);
    let effectiveInitial = cachedApis?._effectiveGroupInitials?.[meta.key];
    
    // Support direct form for single group: initial: ['A', 'B'] instead of { u: ['A', 'B'] }
    if (effectiveInitial === undefined && ctx.overrideInitials && Array.isArray(ctx.overrideInitials)) {
      effectiveInitial = ctx.overrideInitials;
    }
    
    // Support direct form for null: initial: null instead of { u: null }
    if (effectiveInitial === undefined && ctx.overrideInitials === null) {
      effectiveInitial = null;
    }
    
    console.log('[createGroupManager] offset:', offset, 'meta.key:', meta.key, 'effectiveInitial:', effectiveInitial, 'cached:', cachedApis?._effectiveGroupInitials);
    
    // Compute initialMembers from effectiveInitial
    const initialMembers = Array.isArray(effectiveInitial)
      ? new Set(effectiveInitial)
      : effectiveInitial === true
        ? new Set(Object.keys(meta.members))
        : effectiveInitial === null || effectiveInitial === false
          ? new Set<string>()
          : Array.isArray(meta.initial)
            ? new Set(meta.initial)
            : meta.initial === true
              ? new Set(Object.keys(meta.members))
              : new Set<string>();
    const $current = createStore<Set<string>>(initialMembers, {
      sid: `apex:group:${offset}:${meta.key}:$current`,
    });
    const enable = createEvent<string>();
    const disable = createEvent<string>();
    const toggle = createEvent<string>();
    const all = createEvent<boolean>();

    const controllersMap = (ctx.memory as any)[CONTROLLERS_SYM];

    // Initial Sweep: Enable all members once to run their impl and set up connections.
    for (const mKey in meta.members) {
      const member = meta.members[mKey];
      const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;
      mCtrl.engineEnable(true);
    }

    // Now disable the ones that shouldn't be active.
    for (const mKey in meta.members) {
      if (!initialMembers.has(mKey)) {
        const member = meta.members[mKey];
        const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;
        mCtrl.engineDisable();
      }
    }

    for (const mKey in meta.members) {
      const member = meta.members[mKey];
      const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;

      sample({ clock: enable, filter: (key) => key === mKey, target: mCtrl.enable });
      sample({ clock: disable, filter: (key) => key === mKey, target: mCtrl.disable });
      sample({ clock: toggle, filter: (key) => key === mKey, target: mCtrl.toggle });

      sample({ clock: all, filter: (v) => v === true, target: mCtrl.enable });
      sample({ clock: all, filter: (v) => v === false, target: mCtrl.disable });

      sample({
        clock: mCtrl.isActiveStore,
        source: $current,
        fn: (set, active) => {
          const next = new Set(set);
          if (active) next.add(mKey);
          else next.delete(mKey);
          return next;
        },
        target: $current,
      });
    }

    return { $current, enable, disable, toggle, all };
  }

  private injectDependencies(
    target: MaterializedModel,
    dependencies: Record<string, any>,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
  ): void {
    // Track shared deps to use the parent controller instead of creating new stores
    const sharedDeps = (ctx.config && (ctx.config as any).sharedDeps) || {};

    for (const key in dependencies) {
      const propDef = descriptor.props[key];
      if (propDef) {
        const injected = dependencies[key];
        const offset = target.offset + propDef.offset;
        if ((propDef.kind === 'store' || propDef.kind === 'storeWritable') && !is.unit(injected)) {
          const ctrl = ctx.controllersCache.get(target.offset);

          // Check if this dependency is shared (from sharedDeps)
          // If so, we should NOT create a new store but instead inject
          // the existing shared store reference at the parent level
          const isSharedDep = sharedDeps[key];

          if (isSharedDep) {
            // Shared dependency: use parent's controller, don't create a new store
            // For debugging: log shared dependency injection
            ctx.memory[offset] = injected;
            continue;
          }

          // Check if injected is a safeUnit proxy (has RAW_UNIT symbol)
          // If so, extract the raw unit and use it directly
          const rawUnit = (injected as any)?.[RAW_UNIT];
          if (rawUnit && is.unit(rawUnit)) {
            ctx.memory[offset] = injected;
            continue;
          }

          // Regular dependency: create a new store with variant's controller
          const rawStore = createStore(injected, {
            name: key,
            sid: `apex:inject:${target.offset}:${key}`,
          });
          const proxy = safeUnit(rawStore, ctrl, propDef.direction === 'bi');
          (proxy as any)[RAW_UNIT] = rawStore;
          ctx.memory[offset] = proxy;
          continue;
        }
        ctx.memory[offset] = injected;
      }
    }
  }

  /**
   * Creates an instance from a UnionDefinition or GroupDefinition directly.
   * This enables first-class structural type creation via create({ model: UnionDefinition }).
   */
  private createStructuralType(
    definition: UnionDefinition | GroupDefinition,
    options: any,
  ): any {
    // CRITICAL: Save the construction depth BEFORE any nested operations
    // This is needed because when create() is called from within an impl(),
    // the nested engineEnable calls will decrement depth back to 0.
    // We need to restore the parent's depth after we're done.
    const parentDepth = getConstructionDepth();

    // Wrap the structural definition in a synthetic model config
    // The __root key is a convention used by analyzeModel to handle structural types
    // APEX 3.1: Strip deferred flag since we're actively creating this instance
    const definitionWithoutDeferred = { ...definition, deferred: false };
    const syntheticConfig = {
      api: { __root: definitionWithoutDeferred },
    };

    // Create the descriptor for the synthetic model
    const desc = analyzeModel(syntheticConfig);

    // Allocate memory
    const mem = new Array(desc.totalSize);
    // @ts-ignore
    mem[INSTANCES] = new Map() as InstancesCache;
    // @ts-ignore
    mem[CONTROLLERS] = new Map<number, any>();
    // @ts-ignore
    mem[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Determine if instance should be active by default
    const shouldActivate = options?.isActive !== false;

    // Create root controller
    const rootCtrl = new LifecycleCtrl('root', shouldActivate);
    rootCtrl.isRoot = true;
    // @ts-ignore
    mem[CONTROLLERS].set(0, rootCtrl);

    const parentExecutingCtrl = getExecutingCtrl();
    if (parentExecutingCtrl) {
      parentExecutingCtrl.addChild(rootCtrl);
    }

    // Build the context for materialization
    const ctx: MaterializationContext = {
      memory: mem,
      // @ts-ignore
      instancesCache: mem[INSTANCES],
      // @ts-ignore
      controllersCache: mem[CONTROLLERS],
      // @ts-ignore
      managersCache: mem[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
      config: options,
      overrideInitials: options?.initial !== undefined ? options.initial : {},
    };

    // Materialize the synthetic model
    const syntheticModel = { $descriptor: desc, _config: syntheticConfig } as AnyModel;
    const materialized = this.materializeModel(syntheticModel, ctx, 0, rootCtrl);

    // Inject dependencies for all children BEFORE wiring
    // This ensures the injected stores are available when wireImpl creates the deps object
    // Pass null as childKey so deps are resolved from top-level (e.g., deps.paused)
    // rather than requiring the __root wrapper (e.g., deps.__root.paused)
    this.injectDependenciesRecursive(materialized, options, desc, ctx, null);

    // Wire impl logic recursively
    this.wireImplRecursive(syntheticModel, materialized.instance, 0, ctx);

    // Resolve structural initials (initial variant/member selection)
    this.resolveStructuralInitials(materialized, options.initial, ctx);

    // Activate if needed
    if (shouldActivate) {
      rootCtrl.engineEnable(true);
    }

    // Restore the parent's construction depth after all nested enable calls
    // This ensures the parent impl() continues with the correct depth
    setConstructionDepth(parentDepth);

    // Return the __root accessor which contains the union/group API
    // The materialized.instance has __root property pointing to the actual structural type
    return materialized.instance.__root;
  }

  private createPrimitiveUnit(
    propDef: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
  ): void {
    let unit: any;
    let rawStore: any;
    const initialValue = propDef.initial ?? null;
    if (
      propDef.kind === 'store' ||
      propDef.kind === 'storeWritable' ||
      propDef.kind === 'derived'
    ) {
      rawStore = createStore(initialValue, {
        name: propDef.id,
        sid: `apex:unit:${offset}:${propDef.id}`,
      });
      unit = guardStore(rawStore, ctrl, propDef.id || 'store');
      rawStore.on(ctrl.internalReset, () => initialValue);
      rawStore.on(ctrl.teardownTrigger, () => UNREACHABLE);
    } else if (
      propDef.kind === 'event' ||
      propDef.kind === 'eventCallable' ||
      propDef.kind === 'action'
    ) {
      const rawEvent = createEvent({ name: propDef.id });
      unit = guardAction(rawEvent, ctrl, propDef.id || 'action');
    } else if (propDef.kind === 'effect' || propDef.kind === 'effectCallable') {
      const rawEffect = createEffect({ name: propDef.id });
      unit = guardEffect(rawEffect, ctrl, propDef.id || 'effect');
    } else {
      ctx.memory[offset] = propDef.initial;
      return;
    }

    if (
      propDef.isDep &&
      propDef.optional &&
      is.store(unit) &&
      (unit as Store<any>).defaultState === null
    ) {
      const noop = createNoopUnit(propDef);
      if (noop) unit = noop;
    }

    const proxy = safeUnit(unit, ctrl, propDef.direction === 'bi');
    if (rawStore) proxy[RAW_UNIT] = rawStore;
    ctx.memory[offset] = proxy;
  }
}

export const factory = new Factory();

export function create<T1 = any, M extends AnyModel = AnyModel, T2 = any, T3 = any>(
  modelOrConfig: M | CreateOptions<M>,
  options?: Omit<CreateOptions<M>, 'model'>,
): InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>> {
  return factory.create<T1, M, T2, T3>(modelOrConfig, options);
}
