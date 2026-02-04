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
} from 'effector';

import type {
  Model,
  AnyModel,
  PortDirection,
  ModelDescriptor,
} from './types';
import {
  RAW_UNIT,
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  type InstancesCache,
  type ManagersCache,
  createLifecycleCtrl,
  safeUnit,
  setConstructionDepth,
} from './lifecycle';

import { createNoopUnit } from './noop';

// ============================================================================
// V2.0 FACTORY CORE - IRON GRAPH ARCHITECTURE
// ============================================================================

/**
 * MaterializationContext - Context for recursive model materialization.
 * Tracks the memory allocation process and provides access to utilities.
 */
interface MaterializationContext {
  memory: any[];
  instancesCache: InstancesCache;
  controllersCache: Map<number, any>;
  managersCache: ManagersCache;
  parentOffset: number;
  rootController: any;
}

/**
 * MaterializedModel - Result of model materialization.
 * Contains the allocated units and any nested model instances.
 */
interface MaterializedModel {
  instance: any;
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * Factory - V2.0 Factory class for model instantiation and materialization.
 *
 * Implements the dual memory model:
 * - Static Shells: Allocated during Boot Phase (application initialization)
 * - Ephemeral Cores: Allocated dynamically when .enable() is called
 */
export class Factory {
  /**
   * Create a model instance with given dependencies.
   *
   * This is the main factory method for creating model instances.
   * It allocates the static shell (public graph) and materializes all nested models.
   *
   * @param modelDef - The model definition to instantiate
   * @param options - Optional dependencies to inject
   * @returns The model instance
   */
  create<Model = any>(
    modelDef: AnyModel,
    _options?: { deps?: Record<string, any> },
  ): Model {
    const desc = modelDef.$descriptor;

    // Allocate instance memory with dual structure:
    // - Index 0: Reserved (future use)
    // - Index 1+: User-defined properties based on descriptor offsets
    const mem = new Array(desc.totalSize);
    (mem as any)[INSTANCES] = new Map() as InstancesCache;
    (mem as any)[CONTROLLERS] = new Map<number, any>();
    (mem as any)[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Create root lifecycle controller (always active for the shell)
    const rootCtrl = createLifecycleCtrl('root', true);
    (mem as any)[CONTROLLERS].set(0, rootCtrl);

    // Build materialization context
    const ctx: MaterializationContext = {
      memory: mem,
      instancesCache: (mem as any)[INSTANCES],
      controllersCache: (mem as any)[CONTROLLERS],
      managersCache: (mem as any)[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
    };

    // Materialize the model (allocate static shell)
    const materialized = this.materializeModel(modelDef, ctx, 0, rootCtrl);

    // Inject dependencies using identity sharing (direct reference assignment)
    // This creates true identity sharing with zero latency
    if (_options?.deps) {
      this.injectDependencies(materialized, _options.deps, desc, ctx);
    }

    return materialized.instance as Model;
  }

  /**
   * Materialize a model definition into concrete units.
   *
   * This method recursively instantiates nested models and allocates
   * memory slots based on descriptor offsets.
   *
   * @param modelDef - The model definition to materialize
   * @param ctx - The materialization context
   * @param offset - The base offset for this model in memory
   * @param ctrl - The lifecycle controller for this model
   * @returns The materialized model result
   */
  private materializeModel(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): MaterializedModel {
    const desc = modelDef.$descriptor;

    // Store controller at this offset
    ctx.controllersCache.set(offset, ctrl);

    // Materialize API properties (including nested models)
    this.materializeApi(modelDef, ctx, offset, ctrl);

    // Materialize Features
    if (modelDef._config.features) {
      this.materializeFeatures(modelDef, ctx, offset, ctrl);
    }

    // Materialize Modes
    if (modelDef._config.modes) {
      this.materializeModes(modelDef, ctx, offset, ctrl);
    }

    // Create the instance accessor
    const instance = new desc.AccessorClass(ctx.memory, offset, ctrl);

    // Wire the impl function (if present)
    if (modelDef._config.impl) {
      this.wireImpl(modelDef, instance, offset, ctx);
    }

    return {
      instance,
      offset,
      descriptor: desc,
    };
  }

  /**
   * Materialize the API properties of a model.
   *
   * Creates actual effector units for stores, events, effects, etc.
   *
   * @param modelDef - The model definition
   * @param ctx - The materialization context
   * @param offset - The base offset for this model
   * @param ctrl - The lifecycle controller
   */
  private materializeApi(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = modelDef.$descriptor;

    for (const key in desc.props) {
      const propDef = desc.props[key];
      const propOffset = offset + propDef.offset;

      // Create primitive effector unit
      this.createPrimitiveUnit(propDef, propOffset, ctx, ctrl);
    }
  }

  /**
   * Materialize the Features of a model.
   *
   * Features can be static (always active), dynamic, or reactive.
   *
   * @param modelDef - The model definition
   * @param ctx - The materialization context
   * @param offset - The base offset for this model
   * @param ctrl - The lifecycle controller
   */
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

      // Check if this is a dynamic or reactive feature
      const isDynamic = featureDef && typeof featureDef === 'object' && '__type' in featureDef;
      const featureCtrl = isDynamic
        ? createLifecycleCtrl(`feature.${key}`, false)
        : createLifecycleCtrl(`feature.${key}`, true);

      ctx.controllersCache.set(featureOffset, featureCtrl);

      // Get the actual model (unwrap dynamic/reactive wrapper)
      const featureModel = isDynamic ? (featureDef as any).model : featureDef;

      // Recursively materialize the feature model
      this.materializeModel(featureModel, ctx, featureOffset, featureCtrl);

      // Create instance accessor for the feature
      const featureInstance = new featureDesc.descriptor.AccessorClass(
        ctx.memory,
        featureOffset,
        featureCtrl,
      );
      ctx.memory[featureOffset] = featureInstance;
    }
  }

  /**
   * Materialize the Modes of a model.
   *
   * Each mode case is materialized as a separate model instance.
   *
   * @param modelDef - The model definition
   * @param ctx - The materialization context
   * @param offset - The base offset for this model
   * @param ctrl - The lifecycle controller
   */
  private materializeModes(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = modelDef.$descriptor;
    const config = modelDef._config;

    for (const groupName in config.modes) {
      const groupDesc = desc.modes[groupName];

      for (const caseName in groupDesc.cases) {
        const caseDesc = groupDesc.cases[caseName];
        const caseOffset = offset + caseDesc.offset;
        const caseCtrl = createLifecycleCtrl(`${groupName}.${caseName}`, false);

        ctx.controllersCache.set(caseOffset, caseCtrl);

        // Get the mode case model
        const groupConfig = config.modes[groupName];
        const modeCase = (groupConfig as any)[caseName];
        const modeModel = modeCase && typeof modeCase === 'object' && 'model' in modeCase
          ? modeCase.model
          : modeCase;

        // Recursively materialize the mode case
        this.materializeModel(modeModel, ctx, caseOffset, caseCtrl);
      }
    }
  }

  /**
   * Wire the implementation function of a model.
   *
   * This creates the manager APIs and calls the impl function
   * with the appropriate context.
   *
   * @param modelDef - The model definition
   * @param instance - The model instance
   * @param offset - The base offset for this model
   * @param ctx - The materialization context
   */
  private wireImpl(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = modelDef.$descriptor;
    const config = modelDef._config;

    try {
      setConstructionDepth(1);

      // Build manager APIs
      const managerApis: any = { modes: {}, features: {} };

      // Create mode manager APIs
      for (const modeMetadata of desc.modeManagers) {
        managerApis.modes[modeMetadata.groupName] = this.createModeManager(
          modeMetadata,
          offset,
          ctx,
        );
      }

      // Create feature manager APIs
      for (const featureMetadata of desc.featureManagers) {
        if (featureMetadata.type === 'dynamic') {
          const featDesc = desc.features[featureMetadata.key];
          if (!featDesc) continue;
          managerApis.features[featureMetadata.key] = this.createFeatureManager(
            featureMetadata,
            featDesc.offset,
            ctx,
          );
        } else if (featureMetadata.type === 'reactive') {
          const featureDef = config.features?.[featureMetadata.key];
          if (featureDef && typeof featureDef === 'object' && '$control' in featureDef) {
            const $control = (featureDef as any).$control;
            managerApis.features[featureMetadata.key] = {
              $active: $control,
              changed: createEvent<{ from: boolean; to: boolean }>(),
            };
          } else {
            managerApis.features[featureMetadata.key] = null;
          }
        } else {
          managerApis.features[featureMetadata.key] = null;
        }
      }

      // Store manager APIs in memory
      ctx.managersCache.set(offset, managerApis);

      // Build deps object (inputs/dependencies)
      const depsObj: any = {};
      if (config.deps) {
        for (const key in config.deps) {
          depsObj[key] = instance[key];
        }
      }

      // Build api object (outputs/state)
      const apiObj: any = {};
      if (config.api) {
        for (const key in config.api) {
          apiObj[key] = instance[key];
        }
      }

      // Add mode groups to api
      for (const groupName in desc.modes) {
        apiObj[groupName] = instance[groupName];
      }

      // Add static features to api
      for (const featKey in desc.features) {
        const featMetadata = desc.featureManagers.find((fm: any) => fm.key === featKey);
        if (!featMetadata || featMetadata.type === 'static') {
          apiObj[featKey] = instance[featKey];
        }
      }

      // Create the context object
      const mounted = createEvent<void>();
      const context = {
        deps: depsObj,
        api: apiObj,
        modes: managerApis.modes,
        features: managerApis.features,
        mounted,
      };

      // Fire mounted event
      mounted();

      // Call the impl function
      const res = (config.impl as any)(context);
      if (res && typeof res === 'object' && !('__LOCK__' in res)) {
        for (const key in res) {
          const val = res[key];
          const allocated = instance[key];

          if (is.store(allocated) && is.store(val) && allocated !== val) {
            sample({ source: val, target: (allocated as any)[RAW_UNIT] || (allocated as any) });
            const currentState = (val as any).getState();
            if (currentState !== undefined) (allocated as any).setState(currentState);
          } else if (is.event(allocated) && is.event(val) && allocated !== val) {
            sample({ clock: val, target: (allocated as any)[RAW_UNIT] || (allocated as any) });
          }
          instance[key] = val;
        }
      }
    } finally {
      setConstructionDepth(0);
    }
  }

  /**
   * Create a mode manager API.
   *
   * Mode managers provide control over mode switching and activation.
   * NOTE: The inject() method has been REMOVED in v2.0.
   *
   * @param metadata - The mode manager metadata
   * @param offset - The base offset for this model
   * @param ctx - The materialization context
   * @returns The mode manager API
   */
  private createModeManager(
    metadata: any,
    offset: number,
    ctx: MaterializationContext,
  ): any {
    const desc = (ctx.memory[offset] as any)?.$descriptor;
    if (!desc || !desc.modes[metadata.groupName]) {
      return null;
    }

    const $current = createStore<string | null>(null);
    const $idle = $current.map((v) => v === null);
    const manager: any = {
      $current,
      $idle,
    };

    for (const caseName of metadata.cases) {
      const $active = $current.map((v) => v === caseName);
      const enter = createEvent<void>();
      const exit = createEvent<void>();
      const changed = createEvent<{ from: boolean; to: boolean }>();

      sample({
        clock: enter,
        fn: () => caseName,
        target: $current,
      });

      sample({
        clock: exit,
        source: $current,
        filter: (current: any) => current === caseName,
        fn: () => null,
        target: $current,
      });

      const prevActive = createStore(false).on($active, (_, v) => v);

      sample({
        clock: $active,
        filter: (active: any) => active === true,
        target: enter,
      });

      sample({
        clock: $active,
        filter: (active: any) => active === false,
        target: exit,
      });

      sample({
        source: { from: prevActive, to: $active },
        clock: $active,
        filter: (s: any) => s.from !== s.to,
        target: changed,
      });

      manager[caseName] = {
        $active,
        enter,
        exit,
        changed,
        // NOTE: inject() method REMOVED in v2.0
      };
    }

    return manager;
  }

  /**
   * Create a feature manager API.
   *
   * Feature managers provide control over feature activation.
   * NOTE: The inject() method has been REMOVED in v2.0.
   *
   * @param metadata - The feature manager metadata
   * @param _featureOffset - The offset of the feature
   * @param _ctx - The materialization context
   * @returns The feature manager API
   */
  private createFeatureManager(
    metadata: any,
    _featureOffset: number,
    _ctx: MaterializationContext,
  ): any {
    const initial = metadata.initial ?? false;
    const $active = createStore<boolean>(initial);

    const enable = createEvent<void>();
    const disable = createEvent<void>();
    const toggle = createEvent<void>();

    $active.on(enable, () => true).on(disable, () => false);

    sample({
      clock: toggle,
      source: $active,
      fn: (s: any) => !s,
      target: $active,
    });

    const changed = createEvent<{ from: boolean; to: boolean }>();
    const prevActive = createStore(initial).on($active, (_, v) => v);
    sample({
      source: { from: prevActive, to: $active },
      clock: $active,
      filter: (s: any) => s.from !== s.to,
      target: changed,
    });

    const manager: any = {
      $active,
      enable,
      disable,
      toggle,
      changed,
      // NOTE: inject() method REMOVED in v2.0
    };

    return manager;
  }

  /**
   * Inject dependencies using identity sharing (direct reference assignment).
   *
   * This method iterates over the provided dependencies and injects each
   * into the corresponding memory slot using direct reference assignment.
   *
   * For optional dependencies that aren't provided, the slot retains its
   * no-op unit value (created during primitive unit creation).
   *
   * ALL unit kinds ('store', 'event', 'action', 'effect') use direct
   * reference assignment - NO sample-based wiring. This creates true
   * identity sharing with zero latency. The child and parent share the
   * EXACT SAME OBJECT REFERENCE.
   *
   * @param target - The materialized model to inject dependencies into
   * @param dependencies - Record of dependency names to source units
   * @param descriptor - The model descriptor containing property definitions
   * @param ctx - The materialization context containing memory
   */
  private injectDependencies(
    target: MaterializedModel,
    dependencies: Record<string, any>,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
  ): void {
    const mem = ctx.memory;

    for (const key in dependencies) {
      const sourceUnit = dependencies[key];
      const propDef = descriptor.props[key];

      if (propDef) {
        const offset = target.offset + propDef.offset;
        // Direct reference assignment - identity sharing
        // The child and parent now share the EXACT SAME OBJECT REFERENCE
        // Calling child.action causes the parent's action to be called directly
        mem[offset] = sourceUnit;
      }
    }
  }

  /**
   * Create a primitive effector unit (store, event, effect, etc.).
   *
   * @param propDef - The property definition
   * @param offset - The offset in memory
   * @param ctx - The materialization context
   * @param ctrl - The lifecycle controller
   */
  private createPrimitiveUnit(
    propDef: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
  ): void {
    let initial: any;

    if (
      propDef.kind === 'store' ||
      propDef.kind === 'storeWritable' ||
      propDef.kind === 'array' ||
      propDef.kind === 'derived'
    ) {
      initial = createStore(propDef.initial ?? null);
      if (is.store(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (propDef.kind === 'event' || propDef.kind === 'eventCallable' || propDef.kind === 'action') {
      initial = createEvent();
      if (is.event(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (propDef.kind === 'effect' || propDef.kind === 'effectCallable') {
      initial = createEffect();
      if (is.effect(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else {
      initial = propDef.initial;
    }

    // Handle optional dependencies that are not provided
    if (propDef.isDep && propDef.optional && initial === undefined) {
      const noop = createNoopUnit(propDef);
      if (noop) {
        initial = noop;
      }
    }

    ctx.memory[offset] = initial;
  }

  /**
   * Check if a value is a model definition.
   *
   * @param value - The value to check
   * @returns True if the value is a model definition
   */
  private isModelDefinition(value: any): value is AnyModel {
    return (
      typeof value === 'object' &&
      value !== null &&
      ('$descriptor' in value || '_config' in value)
    );
  }
}


// ============================================================================
// HELPER FUNCTIONS FOR DYNAMIC ACTIVATION
// ============================================================================

/**
 * bindPort - Binds a child unit to a parent unit based on port direction.
 *
 * This function creates the appropriate effector connections between
 * child and parent units based on their port directions.
 *
 * @param childUnit - The child's unit to bind
 * @param parentUnit - The parent's unit to bind to
 * @param direction - The port direction ('in', 'out', or 'bi')
 */
export function bindPort(childUnit: any, parentUnit: any, direction: PortDirection): void {
  const childRaw = (childUnit as any)?.[RAW_UNIT] || childUnit;
  const parentRaw = (parentUnit as any)?.[RAW_UNIT] || parentUnit;

  if (!childRaw || !parentRaw) return;

  switch (direction) {
    case 'in':
      if (is.store(parentRaw) && is.store(childRaw)) {
        sample({ source: parentRaw as Unit<any>, target: childRaw as any });
      } else if (is.event(parentRaw) && is.event(childRaw)) {
        sample({ clock: parentRaw as Unit<any>, target: childRaw as any });
      } else if (is.effect(parentRaw) && is.effect(childRaw)) {
        sample({ clock: parentRaw as Unit<any>, target: childRaw as any });
        sample({
          clock: (parentRaw as Effect<any, any, any>).done,
          target: (childRaw as any).done as any,
        });
        sample({
          clock: (parentRaw as Effect<any, any, any>).fail,
          target: (childRaw as any).fail as any,
        });
      }
      break;

    case 'out':
      if (is.event(childRaw) && is.event(parentRaw)) {
        sample({ clock: childRaw as Unit<any>, target: parentRaw as any });
      } else if (is.effect(childRaw) && is.effect(parentRaw)) {
        sample({ clock: childRaw as Unit<any>, target: parentRaw as any });
        sample({
          clock: (parentRaw as Effect<any, any, any>).done,
          target: (childRaw as any).done as any,
        });
        sample({
          clock: (parentRaw as Effect<any, any, any>).fail,
          target: (childRaw as any).fail as any,
        });
      }
      break;

    case 'bi':
      if (is.store(childRaw) && is.store(parentRaw)) {
        sample({ source: parentRaw as Unit<any>, target: childRaw as any });
        if (is.targetable(parentRaw)) {
          sample({ source: childRaw as Unit<any>, target: parentRaw as any });
        }
      }
      break;
  }
}
