import {
  createStore,
  createEvent,
  createEffect,
  is,
  sample,
  combine,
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

    const desc = modelDef.$descriptor;

    // Allocate memory
    const mem = new Array(desc.totalSize);
    // @ts-ignore
    mem[INSTANCES] = new Map() as InstancesCache;
    // @ts-ignore
    mem[CONTROLLERS] = new Map<number, any>();
    // @ts-ignore
    mem[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Root controller
    const shouldActivate = finalOptions?.isActive !== false;
    const rootCtrl = new LifecycleCtrl('root', shouldActivate);
    rootCtrl.isRoot = true;
    // @ts-ignore
    mem[CONTROLLERS].set(0, rootCtrl);

    // Power Waterfall: Register with parent if created inside setup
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
    };

    // Materialize static shell
    const materialized = this.materializeModel(modelDef, ctx, 0, rootCtrl);

    // Identity sharing for dependencies and props
    if (finalOptions?.deps) {
      this.injectDependencies(materialized, finalOptions.deps, desc, ctx);
    }

    // Verify dependencies immediately for root model if it's active
    if (shouldActivate) {
      // @ts-ignore
      rootCtrl.descriptor = desc; // Set descriptor temporarily for verification
      rootCtrl.verifyDependenciesActive(finalOptions.deps || {});
    }

    // Support root-level feature/mode overrides (common with override() utility)
    for (const key in finalOptions) {
      if (
        key === 'deps' ||
        key === 'props' ||
        key === 'features' ||
        key === 'model' ||
        key === 'isActive'
      )
        continue;

      // Handle features
      const featDesc = desc.features[key];
      if (featDesc) {
        const featConfig = finalOptions[key];
        const featOffset = materialized.offset + featDesc.offset;
        const featInstance = ctx.memory[featOffset];
        const featModelDesc = featDesc.descriptor;
        this.injectDependencies(
          { instance: featInstance, offset: featOffset, descriptor: featModelDesc },
          featConfig.deps || featConfig.props || featConfig,
          featModelDesc,
          ctx,
        );
      }

      // Handle modes
      const modeDesc = desc.modes[key];
      if (modeDesc) {
        const groupConfig = finalOptions[key];
        for (const caseName in groupConfig) {
          const caseDesc = modeDesc.cases[caseName];
          if (caseDesc) {
            const caseConfig = groupConfig[caseName];
            const caseOffset = materialized.offset + caseDesc.offset;
            const caseInstance = ctx.memory[caseOffset];
            const caseModelDesc = caseDesc.descriptor;
            this.injectDependencies(
              { instance: caseInstance, offset: caseOffset, descriptor: caseModelDesc },
              caseConfig.deps || caseConfig.props || caseConfig,
              caseModelDesc,
              ctx,
            );
          }
        }
      }
    }

    // V2.0: Deep Injection for features
    if (finalOptions && typeof finalOptions === 'object' && 'features' in finalOptions) {
      const features = finalOptions.features;
      for (const featKey in features) {
        const featConfig = features[featKey];
        const featDesc = desc.features[featKey];
        if (featDesc && featConfig && typeof featConfig === 'object') {
          const featOffset = materialized.offset + featDesc.offset;
          const featInstance = ctx.memory[featOffset];
          const featModelDesc = featDesc.descriptor;
          this.injectDependencies(
            { instance: featInstance, offset: featOffset, descriptor: featModelDesc },
            featConfig.deps || featConfig.props || featConfig,
            featModelDesc,
            ctx,
          );
        }
      }
    }

    // Support for explicit 'props' override or legacy direct options
    const explicitProps = finalOptions.props;
    if (explicitProps) {
      this.injectDependencies(materialized, explicitProps, desc, ctx);
    } else if (finalOptions !== options && finalOptions.model) {
      // It's a config object, but no explicit props. Already handled deps.
    } else if (options) {
      // It's the model + options pattern. If options has no 'deps', assume direct props (Legacy)
      if (!options.deps) {
        this.injectDependencies(materialized, options, desc, ctx);
      }
    }

    // Wire setup logic recursively after injection
    this.wireSetupRecursive(modelDef, materialized.instance, 0, ctx);

    // Active by Default in v2.0
    if (shouldActivate) {
      // Force synchronous enable for the root model to ensure setup runs immediately
      rootCtrl.engineEnable(true);
    }

    return materialized.instance;
  }

  private enqueueEnable(ctrl: LifecycleCtrl) {
    this.queue.push(ctrl);
    this.drainQueue();
  }

  private drainQueue() {
    if (this.isDraining) return;
    // Linearization: If a setup is already in progress, wait for it to finish.
    // The finally block in engineEnable will trigger the next drain.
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
      const featureModel = isDynamic ? featureDef.model : featureDef;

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
        const modeCase = groupConfig[caseName];
        const modeModel =
          modeCase && typeof modeCase === 'object' && 'model' in modeCase
            ? modeCase.model
            : modeCase;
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
        const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, ctrl.isActive);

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
      // Static features: only root-level get autoEnable=true (lazy nesting)
      // Dynamic features: need initial: true for autoEnable
      const autoEnable = (!isDynamic && ctrl.isRoot) || (isDynamic && (featureDef as any).initial === true);
      const featureCtrl = new LifecycleCtrl(`feature.${key}`, autoEnable);
      ctrl.addChild(featureCtrl, autoEnable);

      const featureModel = isDynamic ? featureDef.model : featureDef;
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
    // @ts-ignore
    const controllers = ctx.memory[CONTROLLERS_SYM];

    for (const groupName in config.modes) {
      const groupDesc = desc.modes[groupName];
      for (const caseName in groupDesc.cases) {
        const caseDesc = groupDesc.cases[caseName];
        const caseOffset = offset + caseDesc.offset;
        const caseCtrl = new LifecycleCtrl(`${groupName}.${caseName}`, false);
        // ctrl.addChild(caseCtrl); // Modes are governed by Manager, not Waterfall

        // Store case controller in controllers map so it can be retrieved for mode manager
        controllers.set(caseOffset, caseCtrl);

        const groupConfig = config.modes[groupName];
        const modeCase = groupConfig[caseName];
        const modeModel =
          modeCase && typeof modeCase === 'object' && 'model' in modeCase
            ? modeCase.model
            : modeCase;

        const materialized = this.materializeModel(modeModel, ctx, caseOffset, caseCtrl);
        ctx.memory[caseOffset] = materialized.instance;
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
        for (const key in config.api) {
          const unit = instance[key];
          // Provide RAW unit to setup for writability
          apiObj[key] = unit?.[RAW_UNIT] || unit;
        }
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
        const res = config.setup ? config.setup(context) : undefined;
        mounted();

        if (typeof res === 'function') {
          instance.ctrl.registerCleanup(res);
        } else if (res && typeof res === 'object' && !('__LOCK__' in res)) {
          if (typeof res.cleanup === 'function') {
            instance.ctrl.registerCleanup(res.cleanup);
          }
          if (typeof res.destroy === 'function') {
            instance.ctrl.registerCleanup(res.destroy);
          }
          for (const key in res) {
            const val = res[key];
            const allocated = instance[key];
            const propDef = desc.props[key];

            // 1. Reactive Continuity: If it's a store or event, wire the new one to the old one.
            if (propDef && allocated && val && allocated !== val) {
              const isStore = propDef.kind === 'store' || propDef.kind === 'storeWritable';
              const isEvent =
                propDef.kind === 'event' ||
                propDef.kind === 'eventCallable' ||
                propDef.kind === 'action';

              if (isStore && is.store(val) && is.store(allocated)) {
                sample({
                  // @ts-ignore
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || allocated,
                });
              } else if (isEvent && is.event(val) && is.event(allocated)) {
                sample({
                  // @ts-ignore
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || allocated,
                });
              }
            }

            // 2. API Override: Use shadowing on the instance to ensure the API returns the new value.
            Object.defineProperty(instance, key, {
              value: val,
              enumerable: true,
              configurable: true,
              writable: true,
            });

            // 3. Memory Update: Ensure underlying memory is consistent.
            if (propDef) {
              ctx.memory[offset + propDef.offset] = val;
            } else {
              const featDesc = desc.features[key];
              if (featDesc) {
                ctx.memory[offset + featDesc.offset] = val;
              }
            }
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
    const $current = createStore<string | null>(null);
    const changed = createEvent<{ from: string; to: string }>();

    const transition = sample({
      clock: setMode,
      source: $current,
      filter: (current, next) =>
        current !== next && (next === null || metadata.cases.includes(next)),
      fn: (current, next) => ({ from: current, to: next }),
    });

    // State Update (Must be FIRST to break loops)
    sample({
      clock: transition,
      fn: ({ to }) => to,
      target: $current,
    });

    const controllersMap = (ctx.memory as any)[CONTROLLERS_SYM];

    for (const caseName of metadata.cases) {
      const caseMeta = desc.modes[metadata.groupName].cases[caseName];
      const caseCtrl = controllersMap?.get(offset + caseMeta.offset) as LifecycleCtrl;

      // Sync case.enable -> setMode
      sample({
        clock: caseCtrl.enable,
        source: $current,
        filter: (curr) => curr !== caseName,
        fn: () => caseName,
        target: setMode,
      });

      // Sync transition -> disable old case
      sample({
        clock: transition,
        filter: ({ from }) => from === caseName,
        target: caseCtrl.disable,
      });

      // Sync transition -> enable new case
      sample({
        clock: transition,
        filter: ({ to }) => to === caseName,
        target: caseCtrl.enable,
      });
    }

    // Changed Event
    sample({
      clock: transition,
      filter: ({ from, to }) => from !== null && to !== null,
      fn: ({ from, to }) => ({ from: from!, to: to! }),
      target: changed,
    });

    // Cleanup: Reset mode group when owner is deactivated
    sample({
      clock: ownerCtrl.disable,
      fn: () => null,
      target: setMode,
    });

    return { $current, setMode, changed };
  }

  private createFeatureManager(
    metadata: any,
    _featureOffset: number,
    _ctx: MaterializationContext,
  ): any {
    const initial = metadata.initial ?? false;
    const $active = createStore<boolean>(initial);
    const enable = createEvent<void>(),
      disable = createEvent<void>(),
      toggle = createEvent<void>();
    $active
      .on(enable, () => true)
      .on(disable, () => false)
      .on(toggle, (s: boolean) => !s);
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
        const offset = target.offset + propDef.offset;

        // Support for injecting raw values into stores (Specialization)
        if ((propDef.kind === 'store' || propDef.kind === 'storeWritable') && !is.unit(injected)) {
          const ctrl = ctx.controllersCache.get(target.offset);
          const rawStore = createStore(injected, { name: key });
          const proxy = safeUnit(rawStore, ctrl, propDef.direction === 'bi');
          (proxy as any)[RAW_UNIT] = rawStore;
          ctx.memory[offset] = proxy;
          continue;
        }

        // Nominal Validation for Model dependencies
        if (propDef.kind === 'model' && propDef.model) {
          // TODO: Meticulous symbolic branding check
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
      rawStore = createStore(initialValue, { name: propDef.id });
      unit = guardStore(rawStore, ctrl, propDef.id || 'store');

      // Wire reset logic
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

    // V2.0 Active Defense: Units are now guarded by guardStore/guardAction/etc.

    const proxy = safeUnit(unit, ctrl, propDef.direction === 'bi');
    if (rawStore) proxy[RAW_UNIT] = rawStore;
    ctx.memory[offset] = proxy;
  }
}

export const factory = new Factory();

/**
 * create() is the Engine Runtime that instantiates Blueprints.
 */
export function create<T1 = any, M extends AnyModel = AnyModel, T2 = any, T3 = any>(
  modelOrConfig: M | CreateOptions<M>,
  options?: Omit<CreateOptions<M>, 'model'>,
): InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>> {
  return factory.create<T1, M, T2, T3>(modelOrConfig, options);
}
