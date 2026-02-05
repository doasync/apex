import {
  createStore,
  createEvent,
  createEffect,
  is,
  sample,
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
} from './lifecycle';

import { createNoopUnit } from './noop';

interface MaterializationContext {
  memory: any[];
  instancesCache: InstancesCache;
  controllersCache: Map<number, any>;
  managersCache: ManagersCache;
  parentOffset: number;
  rootController: any;
}

interface MaterializedModel {
  instance: any;
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * Factory - V2.0 Factory class for model instantiation and materialization.
 */
export class Factory {
  private queue: LifecycleCtrl[] = [];
  private isDraining = false;

  /**
   * create() is the Engine (Runtime) that instantiates blueprints.
   */
  constructor() {
    _INTERNALS.enqueueHandler = (ctrl) => this.enqueueEnable(ctrl);
  }

  create<M extends AnyModel>(
    modelDef: M,
    options?: { deps?: Record<string, any>; isActive?: boolean },
  ): InferInstance<M> {
    const desc = modelDef.$descriptor;

    // Allocate memory
    const mem = new Array(desc.totalSize);
    (mem as any)[INSTANCES] = new Map() as InstancesCache;
    (mem as any)[CONTROLLERS] = new Map<number, any>();
    (mem as any)[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Root controller
    const rootCtrl = new LifecycleCtrl('root');
    (mem as any)[CONTROLLERS].set(0, rootCtrl);

    // Power Waterfall: Register with parent if created inside setup
    const parentExecutingCtrl = getExecutingCtrl();
    if (parentExecutingCtrl) {
      parentExecutingCtrl.addChild(rootCtrl);
    }

    const ctx: MaterializationContext = {
      memory: mem,
      instancesCache: (mem as any)[INSTANCES],
      controllersCache: (mem as any)[CONTROLLERS],
      managersCache: (mem as any)[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
    };

    // Materialize static shell
    const materialized = this.materializeModel(modelDef, ctx, 0, rootCtrl);

    // Identity sharing for dependencies
    if (options?.deps) {
      this.injectDependencies(materialized, options.deps, desc, ctx);
    }

    // Wire setup logic recursively after injection
    this.wireSetupRecursive(modelDef, materialized.instance, 0, ctx);

    // Active by Default in v2.0
    const shouldActivate = options?.isActive !== false;
    if (shouldActivate) {
      this.enqueueEnable(rootCtrl);
    }

    return materialized.instance as InferInstance<M>;
  }

  private enqueueEnable(ctrl: LifecycleCtrl) {
    this.queue.push(ctrl);
    this.drainQueue();
  }

  private drainQueue() {
    if (this.isDraining) return;
    this.isDraining = true;
    _INTERNALS.isQueueProcessing = true;
    try {
      while (this.queue.length > 0) {
        const ctrl = this.queue.shift();
        if (ctrl) ctrl.engineEnable(true);
      }
    } finally {
      _INTERNALS.isQueueProcessing = false;
      this.isDraining = false;
    }
  }

  private materializeModel(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): MaterializedModel {
    const desc = modelDef.$descriptor;
    ctx.controllersCache.set(offset, ctrl);

    this.materializeApi(modelDef, ctx, offset, ctrl);

    if (modelDef._config.features) {
      this.materializeFeatures(modelDef, ctx, offset, ctrl);
    }

    if (modelDef._config.modes) {
      this.materializeModes(modelDef, ctx, offset, ctrl);
    }

    const instance = new desc.AccessorClass(ctx.memory, offset, ctrl);

    return {
      instance,
      offset,
      descriptor: desc,
    };
  }

  private wireSetupRecursive(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = modelDef.$descriptor;
    
    // Wire this level
    this.wireSetup(modelDef, instance, offset, ctx);

    // Recurse into nested models in API
    for (const key in desc.props) {
      const propDef = desc.props[key];
      if (propDef.kind === 'model' && propDef.model) {
        const nestedOffset = offset + propDef.offset;
        const nestedInstance = ctx.memory[nestedOffset];
        if (nestedInstance) {
          this.wireSetupRecursive(propDef.model, nestedInstance, nestedOffset, ctx);
        }
      }
    }

    // Recurse into features
    const config = modelDef._config;
    for (const key in config.features) {
      const featureDef = config.features[key];
      const featureDesc = desc.features[key];
      const featureOffset = offset + featureDesc.offset;
      const featureInstance = ctx.memory[featureOffset];
      const isDynamic = featureDef && typeof featureDef === 'object' && '__type' in featureDef;
      const featureModel = isDynamic ? (featureDef as any).model : featureDef;
      
      if (featureInstance && featureModel) {
        this.wireSetupRecursive(featureModel, featureInstance, featureOffset, ctx);
      }
    }
    
    // Recurse into modes
    for (const groupName in config.modes) {
      const groupDesc = desc.modes[groupName];
      for (const caseName in groupDesc.cases) {
        const caseDesc = groupDesc.cases[caseName];
        const caseOffset = offset + caseDesc.offset;
        const groupConfig = config.modes[groupName];
        const modeCase = (groupConfig as any)[caseName];
        const modeModel = modeCase && typeof modeCase === 'object' && 'model' in modeCase ? modeCase.model : modeCase;
        const caseInstance = ctx.memory[caseOffset];
        
        if (caseInstance && modeModel) {
          this.wireSetupRecursive(modeModel, caseInstance, caseOffset, ctx);
        }
      }
    }
  }

  private materializeApi(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = modelDef.$descriptor;
    for (const key in desc.props) {
      const propDef = desc.props[key];
      if (propDef.kind === 'model' && propDef.model) {
        const nestedModel = propDef.model;
        const nestedDesc = nestedModel.$descriptor;
        const nestedOffset = offset + propDef.offset;
        const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`);
        
        this.materializeModel(nestedModel, ctx, nestedOffset, nestedCtrl);
        const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, nestedOffset, nestedCtrl);
        ctx.memory[nestedOffset] = nestedInstance;
        
        // Waterfall linkage
        ctrl.addChild(nestedCtrl);
      } else {
        this.createPrimitiveUnit(propDef, offset + propDef.offset, ctx, ctrl);
      }
    }
  }

  private materializeFeatures(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = modelDef.$descriptor;
    const config = modelDef._config;

    for (const key in config.features) {
      const featureDef = config.features[key];
      const featureDesc = desc.features[key];
      const featureOffset = offset + featureDesc.offset;

      const isDynamic = featureDef && typeof featureDef === 'object' && '__type' in featureDef;
      const featureCtrl = new LifecycleCtrl(`feature.${key}`);
      featureCtrl.isActive = !isDynamic;
      ctrl.addChild(featureCtrl); // Features cascade with parent lifecycle

      const featureModel = isDynamic ? (featureDef as any).model : featureDef;
      this.materializeModel(featureModel, ctx, featureOffset, featureCtrl);

      const featureInstance = new featureDesc.descriptor.AccessorClass(
        ctx.memory,
        featureOffset,
        featureCtrl,
      );
      ctx.memory[featureOffset] = featureInstance;
    }
  }

  private materializeModes(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = modelDef.$descriptor;
    const config = modelDef._config;
    const controllers = (ctx.memory as any)[CONTROLLERS_SYM];

    for (const groupName in config.modes) {
      const groupDesc = desc.modes[groupName];
      for (const caseName in groupDesc.cases) {
        const caseDesc = groupDesc.cases[caseName];
        const caseOffset = offset + caseDesc.offset;
        const caseCtrl = new LifecycleCtrl(`${groupName}.${caseName}`);
        caseCtrl.isActive = false;
        // ctrl.addChild(caseCtrl); // Modes are governed by Manager, not Waterfall

        // Store case controller in controllers map so it can be retrieved for mode manager
        controllers.set(caseOffset, caseCtrl);

        const groupConfig = config.modes[groupName];
        const modeCase = (groupConfig as any)[caseName];
        const modeModel = modeCase && typeof modeCase === 'object' && 'model' in modeCase ? modeCase.model : modeCase;

        this.materializeModel(modeModel, ctx, caseOffset, caseCtrl);
      }
    }
  }

  private wireSetup(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = modelDef.$descriptor;
    const config = modelDef._config;

    try {
      setConstructionDepth(1);
      const managerApis: any = { modes: {}, features: {} };

      // Create mode managers (v2 Switchboard)
      for (const modeMetadata of desc.modeManagers) {
        managerApis.modes[modeMetadata.groupName] = this.createModeManager(
          modeMetadata,
          offset,
          ctx,
          desc,
          instance.ctrl,
        );
      }

      // Create feature managers
      for (const featureMetadata of desc.featureManagers) {
        if (featureMetadata.type === 'dynamic') {
          const featDesc = desc.features[featureMetadata.key];
          managerApis.features[featureMetadata.key] = this.createFeatureManager(
            featureMetadata,
            featDesc.offset,
            ctx,
          );
        }
      }

      ctx.managersCache.set(offset, managerApis);

      const depsObj: any = {};
      if (config.deps) {
        for (const key in config.deps) depsObj[key] = instance[key];
      }

      const apiObj: any = {};
      if (config.api) {
        for (const key in config.api) apiObj[key] = instance[key];
      }

      // Flatten modes and features into API object
      for (const groupName in desc.modes) {
        apiObj[groupName] = instance[groupName];
      }
      for (const featKey in desc.features) {
        apiObj[featKey] = instance[featKey];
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

      const setupFn = () => {
        mounted();
        const res = config.setup ? (config.setup as any)(context) : undefined;

        if (typeof res === 'function') {
          instance.ctrl.registerCleanup(res);
        } else if (res && typeof res === 'object' && !('__LOCK__' in res)) {
          if (typeof (res as any).cleanup === 'function') {
            instance.ctrl.registerCleanup((res as any).cleanup);
          }
          if (typeof (res as any).destroy === 'function') {
            instance.ctrl.registerCleanup((res as any).destroy);
          }
          for (const key in res) {
            const val = (res as any)[key];
            const allocated = instance[key];

            if (is.store(allocated) && is.store(val) && allocated !== val) {
              sample({
                clock: val as Unit<any>,
                target: (allocated as any)[RAW_UNIT] || (allocated as any),
              });
            } else if (is.event(allocated) && is.event(val) && allocated !== val) {
              sample({
                clock: val as Unit<any>,
                target: (allocated as any)[RAW_UNIT] || (allocated as any),
              });
            }
            instance[key] = val;
          }
        }
      };

      instance.ctrl.attachSetup(
        setupFn,
        { deps: depsObj },
        ctx.memory,
        offset,
        desc,
        ctx.managersCache,
      );
    } finally {
      setConstructionDepth(0);
    }
  }

  private createModeManager(
    metadata: any,
    offset: number,
    ctx: MaterializationContext,
    desc: ModelDescriptor,
    ownerCtrl: LifecycleCtrl,
  ): any {
    const setMode = createEvent<string | null>();
    const $current = (createStore as any)(null);
    const changed = createEvent<{ from: string; to: string }>();

    // Reset mode group when owner is deactivated
    $current.reset(ownerCtrl.disable);

    for (const caseName of metadata.cases) {
      const caseMeta = desc.modes[metadata.groupName].cases[caseName];
      const caseCtrl = (ctx.memory as any)[CONTROLLERS_SYM]?.get(offset + caseMeta.offset) as LifecycleCtrl;
      const enable = caseCtrl.enable;
      const disable = caseCtrl.disable;

      // 1. Alias: case.enable -> group switch (User Command)
      sample({
        clock: enable as Unit<void>,
        source: $current as Store<string | null>,
        filter: (current: string | null) => current !== caseName,
        fn: () => caseName,
        target: setMode as any,
      });

      // 2. Engine: Deactivate old mode case (Before store update)
      sample({
        clock: setMode as Unit<string | null>,
        source: $current as Store<string | null>,
        filter: (current: string | null, next: string | null) =>
          current === caseName && next !== caseName,
        target: disable as any,
      });
    }

    // 3. Changed Event (Before store update)
    sample({
      clock: setMode as Unit<string | null>,
      source: $current as Store<string | null>,
      filter: (from, to) =>
        from !== null && to !== null && from !== to && metadata.cases.includes(to as string),
      fn: (from, to) => ({ from: from!, to: to! }),
      target: changed as any,
    });

    // 4. Update the source of truth store
    sample({
      clock: setMode as Unit<string | null>,
      filter: (next): next is string | null =>
        next === null || metadata.cases.includes(next as string),
      target: $current as any,
    });

    // 5. Engine: Activate new mode case (After store update to break loops)
    for (const caseName of metadata.cases) {
      const caseMeta = desc.modes[metadata.groupName].cases[caseName];
      const caseCtrl = (ctx.memory as any)[CONTROLLERS_SYM]?.get(offset + caseMeta.offset) as LifecycleCtrl;
      const enable = caseCtrl.enable;

      sample({
        clock: $current.updates as Unit<string | null>,
        filter: (next: string | null): next is string => next === caseName,
        target: enable as any,
      });
    }

    return { $current, setMode, changed };
  }

  private createFeatureManager(
    metadata: any,
    _featureOffset: number,
    _ctx: MaterializationContext,
  ): any {
    const initial = metadata.initial ?? false;
    const $active = createStore<boolean>(initial);
    const enable = createEvent<void>(), disable = createEvent<void>(), toggle = createEvent<void>();
    $active.on(enable, () => true).on(disable, () => false).on(toggle, (s: boolean) => !s);
    return { $active, enable, disable, toggle };
  }

  private injectDependencies(
    target: MaterializedModel,
    dependencies: Record<string, any>,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
  ): void {
    for (const key in dependencies) {
      const propDef = descriptor.props[key];
      if (propDef) {
        const injected = dependencies[key];
        
        // Nominal Validation for Model dependencies
        if (propDef.kind === 'model' && (propDef as any).model) {
          const requiredModel = (propDef as any).model;
          // Check if it's an instance (GeneratedAccessor) and has the correct model blueprint
          // We can check descriptor identity or model definition identity
          // For now, let's assume it's valid if it looks like an instance
          // TODO: Meticulous symbolic branding check
        }
        
        ctx.memory[target.offset + propDef.offset] = injected;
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
    if (propDef.kind === 'store' || propDef.kind === 'storeWritable' || propDef.kind === 'array' || propDef.kind === 'derived') {
      const initial = propDef.initial ?? null;
      unit = createStore(initial);
    } else if (propDef.kind === 'event' || propDef.kind === 'eventCallable' || propDef.kind === 'action') {
      unit = createEvent();
    } else if (propDef.kind === 'effect' || propDef.kind === 'effectCallable') {
      unit = createEffect();
    } else {
      ctx.memory[offset] = propDef.initial;
      return;
    }

    if (propDef.isDep && propDef.optional && is.store(unit) && (unit as Store<any>).defaultState === null) {
      const noop = createNoopUnit(propDef);
      if (noop) unit = noop;
    }

    // Wire internal reset
    if (is.store(unit)) {
      (unit as any).on((ctrl as any).internalReset, () => propDef.initial);
      (unit as any).on((ctrl as any).teardownTrigger, () => UNREACHABLE);
      if (!propDef.isDep) {
        ctrl.registerOutputStore(unit);
      }
    }

    ctx.memory[offset] = safeUnit(unit, ctrl);
  }
}

export const factory = new Factory();

/**
 * create() is the Engine Runtime that instantiates Blueprints.
 */
export function create<M extends AnyModel>(
  modelDef: M,
  options?: { deps?: Record<string, any>; isActive?: boolean },
): InferInstance<M> {
  return factory.create<M>(modelDef, options);
}
