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
    
    console.log('[create] New instance, managersCache ref:', mem[MANAGERS] === (globalThis as any)._lastManagersCache, 'size:', mem[MANAGERS].size);
    (globalThis as any)._lastManagersCache = mem[MANAGERS];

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
  ): void {
    // 1. Resolve and inject into units
    for (const key in descriptor.props) {
      const prop = descriptor.props[key];
      if (prop.isDep) {
        const injected = this.resolveDependency(key, childKey, config);
        if (injected !== undefined) {
          const offset = target.offset + prop.offset;
          if ((prop.kind === 'store' || prop.kind === 'storeWritable') && !is.unit(injected)) {
            const ctrl = ctx.controllersCache.get(target.offset);
            const rawStore = createStore(injected, {
              name: key,
              sid: `apex:dep:${target.offset}:${key}`,
            });
            const proxy = safeUnit(rawStore, ctrl, prop.direction === 'bi');
            (proxy as any)[RAW_UNIT] = rawStore;
            ctx.memory[offset] = proxy;
          } else {
            ctx.memory[offset] = injected;
          }
        }
      }
    }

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
        );
      }
    }

    // 3. Recurse into Union Variants
    for (const manager of descriptor.unionManagers) {
      for (const vKey in manager.variants) {
        const variant = manager.variants[vKey];
        const vOffset = target.offset + variant.offset;
        const vInstance = ctx.memory[vOffset];
        this.injectDependenciesRecursive(
          { instance: vInstance, offset: vOffset, descriptor: variant.descriptor },
          config,
          variant.descriptor,
          ctx,
          vKey,
        );
      }
    }

    // 4. Recurse into Group Members
    for (const manager of descriptor.groupManagers) {
      for (const mKey in manager.members) {
        const member = manager.members[mKey];
        const mOffset = target.offset + member.offset;
        const mInstance = ctx.memory[mOffset];
        this.injectDependenciesRecursive(
          { instance: mInstance, offset: mOffset, descriptor: member.descriptor },
          config,
          member.descriptor,
          ctx,
          mKey,
        );
      }
    }
  }

  private resolveDependency(reqName: string, childKey: string | null, config: any): any {
    if (childKey && config.deps?.[childKey]?.[reqName]) return config.deps[childKey][reqName];
    if (config.deps?.[reqName]) return config.deps[reqName];
    if (config.sharedDeps?.[reqName]) return config.sharedDeps[reqName];
    if (config.props?.[reqName]) return config.props[reqName];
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
        const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, ctrl.isActive);
        ctrl.addChild(nestedCtrl);

        this.materializeModel(nestedModel, ctx, absOffset, nestedCtrl);
        const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, absOffset, nestedCtrl);
        ctx.memory[absOffset] = nestedInstance;
      } else if (propDef.kind === 'union' && propDef.union) {
        this.materializeUnion(key, propDef.union, offset, ctx, ctrl);
      } else if (propDef.kind === 'group' && propDef.group) {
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
        managerApis.modes[meta.key] = this.createUnionManager(
          meta,
          offset,
          ctx,
          instance.ctrl,
        );
      }

      for (const meta of desc.groupManagers) {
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
      if (config.api) {
        for (const key in config.api) {
          const unit = instance[key];
          apiObj[key] = unit?.[RAW_UNIT] || unit;
        }
      }

      const mounted = createEvent<void>();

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
          for (const key in res) {
            const val = res[key];
            const allocated = instance[key];
            const propDef = desc.props[key];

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
        console.log('[createUnionManager] Disabling non-initial variant:', vKey, 'isActive before:', vCtrl.isActive);
        vCtrl.engineDisable();
        console.log('[createUnionManager] Disabled non-initial variant:', vKey, 'isActive after:', vCtrl.isActive);
      }
    }

    for (const vKey in meta.variants) {
      const variant = meta.variants[vKey];
      const vCtrl = controllersMap.get(offset + variant.offset) as LifecycleCtrl;

      sample({
        clock: setMode,
        filter: (next) => next === vKey,
        target: vCtrl.enable,
      });
      sample({
        clock: setMode,
        filter: (next) => next !== vKey,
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
