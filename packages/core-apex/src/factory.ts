import {
  createStore,
  createEvent,
  createEffect,
  is,
  createNode,
  withRegion,
  clearNode,
  sample,
  type Store,
  type Event,
  type Effect,
  type EventCallable,
  type Node,
  type StoreWritable,
  type Unit,
} from 'effector';

import type {
  Model,
  CreateOptions,
  InferInstance,
  ResolveShape,
  DeepPartial,
  SubstituteGeneric,
  GenericKeys,
  RequiredInitials,
  Definition,
  ModeManagerMetadata,
  FeatureManagerMetadata,
  InjectConfig,
  ModeGroupManager,
  SingleModeManager,
  FeatureManager,
  PortDirection,
} from './types';
import type { Generic, T_MARKER } from './mapper';
import {
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  RAW_UNIT,
  type InstancesCache,
  type ManagersCache,
  createLifecycleCtrl,
  safeUnit,
  setConstructionDepth,
  attachReset,
  resetMemoryState,
  purgeInstances,
} from './lifecycle';

import { createNoopUnit } from './noop';

// ============================================================================
// FACTORY & INSTANCE LOGIC
// ============================================================================

/**
 * create - Factory function for instantiating model instances.
 */
export function create<G = Generic<'T'>, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
export function create<G = Generic<'T'>, M extends Model = Model>(
  model: M,
  ...args: M extends Model<infer P, any, any, any, any>
    ? GenericKeys<P> extends never
      ? [legacyOverrides?: DeepPartial<SubstituteGeneric<InferInstance<M>, G>>]
      : [
          legacyOverrides: DeepPartial<SubstituteGeneric<InferInstance<M>, G>> &
            RequiredInitials<P, SubstituteGeneric<InferInstance<M>, G>>,
        ]
    : [legacyOverrides?: any]
): SubstituteGeneric<InferInstance<M>, G>;
// Implementation
export function create(optionsOrModel: any, ...args: any[]): any {
  let modelDef: any;
  let props: any = {};
  let deps: any = {};
  let features: any = {};

  const legacyOverridesArg = args[0];

  if (typeof optionsOrModel === 'object' && optionsOrModel !== null && 'model' in optionsOrModel) {
    modelDef = optionsOrModel.model;
    deps = optionsOrModel.deps || {};
    props = optionsOrModel.api || optionsOrModel.props || {};
    features = optionsOrModel.features || {};
  } else if (
    typeof optionsOrModel === 'object' &&
    optionsOrModel !== null &&
    '_config' in optionsOrModel
  ) {
    modelDef = optionsOrModel;
    props = legacyOverridesArg || {};
  } else {
    modelDef = optionsOrModel;
    props = {};
    deps = {};
  }

  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = new Map() as InstancesCache;
  (mem as any)[CONTROLLERS] = new Map<number, any>();
  (mem as any)[MANAGERS] = new Map<number, any>() as ManagersCache;
  const rootCtrl = createLifecycleCtrl('root', true);
  (mem as any)[CONTROLLERS].set(0, rootCtrl);

  const inst = new desc.AccessorClass(mem, 0, rootCtrl);

  try {
    setConstructionDepth(1);
    walkAlloc(modelDef, 0, { ...props, ...features }, rootCtrl, mem);
    // Wire everything STATICALLY to support fork()
    walkLogic(modelDef, inst, 0, true, deps, mem);
  } finally {
    setConstructionDepth(0);
  }

  return inst as any;
}

// ============================================================================
// HELPER FUNCTIONS FOR MANAGER API CREATION
// ============================================================================

/**
 * createModeManager - Creates runtime manager API for a mode group.
 */
function createModeManager(
  metadata: ModeManagerMetadata,
  ctrl: any,
  modeGroupDescriptor?: any,
  memory?: any[],
  groupOffset?: number,
): ModeGroupManager<Record<string, any>> {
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
      filter: (current) => current === caseName,
      fn: () => null,
      target: $current,
    });

    const prevActive = createStore(false).on($active, (_, v) => v);

    // Auto-fire lifecycle events
    sample({
      clock: $active,
      filter: (active) => active === true,
      target: enter,
    });

    sample({
      clock: $active,
      filter: (active) => active === false,
      target: exit,
    });

    sample({
      source: { from: prevActive, to: $active },
      clock: $active,
      filter: (s) => s.from !== s.to,
      target: changed,
    });

    // Create inject method if we have the necessary metadata
    const inject = (deps: Record<string, Unit<any>>) => {
      if (!modeGroupDescriptor || !memory || groupOffset === undefined) {
        console.warn('[Apex] Mode manager inject: Missing metadata for injection');
        return;
      }

      const caseDesc = modeGroupDescriptor.cases[caseName];
      if (!caseDesc) {
        return;
      }

      const caseOffset = groupOffset + caseDesc.offset;
      const childDescriptor = caseDesc.descriptor;
      const propsDef = childDescriptor.props;
      if (!propsDef) {
        return;
      }

      // Validate and bind each dependency
      for (const key in propsDef) {
        const propDef = propsDef[key];
        if (!propDef.isDep) continue; // Only bind deps, not regular props

        const providedDep = deps[key];
        const childUnit = memory[caseOffset + propDef.offset];

        // Check if dep is optional and not provided
        if (propDef.optional && !providedDep) {
          // Inject a no-op unit for optional deps
          const noopUnit = createNoopUnit(propDef as any);
          if (noopUnit) {
            memory[caseOffset + propDef.offset] = noopUnit;
          }
          continue;
        }

        // Validate that required deps are provided
        if (!propDef.optional && !providedDep) {
          throw new Error(`[Apex] Required dependency '${key}' not provided to inject()`);
        }

        // Bind the ports based on direction
        if (providedDep && childUnit) {
          bindPort(childUnit, providedDep, propDef.direction);
        }
      }
    };

    manager[caseName] = {
      $active,
      enter,
      exit,
      changed,
      inject,
    };
  }

  return manager as ModeGroupManager<Record<string, any>>;
}

/**
 * createFeatureManager - Creates runtime manager API for a dynamic feature.
 */
function createFeatureManager(
  metadata: FeatureManagerMetadata,
  ctrl: any,
  featureDescriptor?: any,
  memory?: any[],
  featureOffset?: number,
): FeatureManager {
  const initial = metadata.initial ?? false;
  const $active = createStore<boolean>(initial);

  const enable = createEvent<void>();
  const disable = createEvent<void>();
  const toggle = createEvent<void>();

  $active.on(enable, () => true).on(disable, () => false);

  sample({
    clock: toggle,
    source: $active,
    fn: (s) => !s,
    target: $active,
  });

  const changed = createEvent<{ from: boolean; to: boolean }>();
  const prevActive = createStore(initial).on($active, (_, v) => v);
  sample({
    source: { from: prevActive, to: $active },
    clock: $active,
    filter: (s) => s.from !== s.to,
    target: changed,
  });

  // Create the inject method if we have the necessary metadata
  const inject = (deps: Record<string, Unit<any>>) => {
    if (!featureDescriptor || !memory || featureOffset === undefined) {
      console.warn('[Apex] Feature manager inject: Missing metadata for late injection');
      return;
    }

    // Get the feature's API (which includes deps marked with isDep)
    const propsDef = featureDescriptor.props;
    if (!propsDef) {
      return;
    }

    // Validate and bind each dependency
    for (const key in propsDef) {
      const propDef = propsDef[key];
      if (!propDef.isDep) continue; // Only bind deps, not regular props

      const providedDep = deps[key];
      const childUnit = memory[featureOffset + propDef.offset];

      // Check if dep is optional and not provided
      if (propDef.optional && !providedDep) {
        // Inject a no-op unit for optional deps
        const noopUnit = createNoopUnit(propDef);
        if (noopUnit) {
          memory[featureOffset + propDef.offset] = noopUnit;
        }
        continue;
      }

      // Validate that required deps are provided
      if (!propDef.optional && !providedDep) {
        throw new Error(`[Apex] Required dependency '${key}' not provided to inject()`);
      }

      // Bind the ports based on direction
      if (providedDep && childUnit) {
        bindPort(childUnit, providedDep, propDef.direction);
      }
    }
  };

  const manager: any = {
    $active,
    enable,
    disable,
    toggle,
    changed,
  };

  // Only include inject method for dynamic features with metadata
  if (featureDescriptor && memory && featureOffset !== undefined) {
    manager.inject = inject;
  }

  return manager as FeatureManager;
}

/**
 * applyInjection - Applies dependency injection from parent scope to child mode case.
 */
function applyInjection(
  injectFn: (scope: any) => Partial<any>,
  parentScope: any,
  childDescriptor: any,
  childMemory: any[],
  childOffset: number,
): void {
  const injections = injectFn(parentScope);
  for (const key in injections) {
    const propDef = childDescriptor.props[key];
    if (propDef) {
      childMemory[childOffset + propDef.offset] = injections[key];
    }
  }
}

/**
 * bindPort - Binds a child unit to a parent unit based on port direction.
 *
 * This function creates the appropriate effector connections between
 * child and parent units based on their port directions:
 *
 * - 'in' (parent → child): Parent provides to child - child listens
 *   - Event/EventCallable → Event: sample with clock from parent
 *   - Store → Store: derived store or subscription
 *   - Effect → Effect: watch done/fail events
 *
 * - 'out' (child → parent): Child provides to parent - child triggers
 *   - Event/EventCallable → Event: sample with clock from child
 *   - Effect → Effect: child watches parent done/fail
 *
 * - 'bi' (bidirectional): Two-way binding
 *   - StoreWritable → StoreWritable: mutual updates
 *
 * @param childUnit - The child's unit to bind
 * @param parentUnit - The parent's unit to bind to
 * @param direction - The port direction ('in', 'out', or 'bi')
 */
function bindPort(childUnit: any, parentUnit: any, direction: PortDirection): void {
  const childRaw = (childUnit as any)?.[RAW_UNIT] || childUnit;
  const parentRaw = (parentUnit as any)?.[RAW_UNIT] || parentUnit;

  if (!childRaw || !parentRaw) return;

  switch (direction) {
    case 'in':
      // Parent provides to child - child listens/receives
      if (is.store(parentRaw) && is.store(childRaw)) {
        sample({ source: parentRaw as Unit<any>, target: childRaw as any });
      } else if (is.event(parentRaw) && is.event(childRaw)) {
        sample({ clock: parentRaw as Unit<any>, target: childRaw as any });
      } else if (is.effect(parentRaw) && is.effect(childRaw)) {
        // Mirror effect execution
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
      // Child provides to parent - parent listens/receives
      if (is.event(childRaw) && is.event(parentRaw)) {
        sample({ clock: childRaw as Unit<any>, target: parentRaw as any });
      } else if (is.effect(childRaw) && is.effect(parentRaw)) {
        // Child triggers parent's effect, parent's result flows back to child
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
      // Two-way binding between stores
      if (is.store(childRaw) && is.store(parentRaw)) {
        // Parent → Child
        sample({ source: parentRaw as Unit<any>, target: childRaw as any });
        // Child → Parent (if parent is targetable/writable)
        if (is.targetable(parentRaw)) {
          sample({ source: childRaw as Unit<any>, target: parentRaw as any });
        }
      }
      break;
  }
}

// ============================================================================
// PHASE 1: ALLOCATION & HYDRATION
// ============================================================================

function walkAlloc(m: Model, offset: number, overrides: any, ctrl: any, mem: any[]): void {
  const d = m.$descriptor;
  (mem as any)[CONTROLLERS].set(offset, ctrl);

  // Allocate API (including deps)
  for (const k in d.props) {
    const f = d.props[k];
    const val = overrides?.[k];
    let initial: any;

    if (
      f.kind === 'store' ||
      f.kind === 'storeWritable' ||
      f.kind === 'array' ||
      f.kind === 'derived'
    ) {
      initial =
        val !== undefined
          ? is.unit(val)
            ? val
            : createStore(val)
          : createStore(f.initial ?? null);
      if (is.store(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'event' || f.kind === 'eventCallable') {
      initial = val || createEvent();
      if (is.event(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'effect' || f.kind === 'effectCallable') {
      initial = val || createEffect();
      if (is.effect(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else {
      initial = val !== undefined ? val : f.initial;
    }

    // Handle optional dependencies that are not provided
    if (f.isDep && f.optional && initial === undefined) {
      const noop = createNoopUnit(f as any);
      if (noop) {
        initial = noop;
      }
    }

    mem[offset + f.offset] = initial;
  }

  // Allocate features
  if (m._config.features) {
    for (const k in d.features) {
      const featMetadata = d.featureManagers.find((fm) => fm.key === k);
      const isStatic = !featMetadata || featMetadata.type === 'static';
      const featCtrl = isStatic ? ctrl : createLifecycleCtrl(`feature.${k}`, isStatic);

      const featureDef = m._config.features[k];
      const featureModel =
        featMetadata && featMetadata.type !== 'static' ? (featureDef as any).model : featureDef;

      walkAlloc(featureModel, offset + d.features[k].offset, overrides?.[k], featCtrl, mem);
    }
  }

  // Allocate modes
  if (m._config.modes) {
    for (const gn in d.modes) {
      const groupConfig = m._config.modes[gn];
      const isLegacy = !d.modeManagers.find((mm) => mm.groupName === gn);

      for (const cn in d.modes[gn].cases) {
        const caseOffset = offset + d.modes[gn].cases[cn].offset;
        const caseCtrl = createLifecycleCtrl(`${gn}.${cn}`, false);

        const modeCase = isLegacy ? (groupConfig as any).cases[cn] : (groupConfig as any)[cn];
        const model =
          modeCase && typeof modeCase === 'object' && 'model' in modeCase
            ? modeCase.model
            : modeCase;

        walkAlloc(model, caseOffset, overrides?.[gn]?.[cn], caseCtrl, mem);
      }
    }
  }
}

// ============================================================================
// PHASE 2: LOGIC WIRING (STATIC RECURSION)
// ============================================================================

function walkLogic(
  m: Model,
  instance: any,
  offset: number,
  isRoot: boolean,
  ctx: any,
  mem: any[],
): void {
  const d = m.$descriptor;
  const ctrl = (mem as any)[CONTROLLERS].get(offset);

  // Build manager APIs before calling impl
  const managerApis: any = { modes: {}, features: {} };

  // Create mode manager APIs
  for (const modeMetadata of d.modeManagers) {
    managerApis.modes[modeMetadata.groupName] = createModeManager(
      modeMetadata,
      ctrl,
      d.modes[modeMetadata.groupName],
      mem,
      offset,
    );
  }

  // Create feature manager APIs
  for (const featureMetadata of d.featureManagers) {
    if (featureMetadata.type === 'dynamic') {
      const featDesc = d.features[featureMetadata.key];
      if (!featDesc) {
        continue;
      }
      const featOffset = offset + featDesc.offset;
      managerApis.features[featureMetadata.key] = createFeatureManager(
        featureMetadata,
        ctrl,
        featDesc.descriptor,
        mem,
        featOffset,
      );
    } else if (featureMetadata.type === 'reactive') {
      const featureDef = m._config.features?.[featureMetadata.key];
      if (featureDef && typeof featureDef === 'object' && '$control' in featureDef) {
        const $control = (featureDef as any).$control;
        managerApis.features[featureMetadata.key] = {
          $active: $control,
          changed: createEvent<{ from: boolean; to: boolean }>(),
        };
      }
    } else {
      // Static features have no manager - set to null for consistent API
      managerApis.features[featureMetadata.key] = null;
    }
  }

  // Store manager APIs in memory
  (mem as any)[MANAGERS].set(offset, managerApis);

  // Execute impl with new context object
  if (m._config.impl) {
    // Create the mounted event
    const mounted = createEvent<void>();

    // Build deps object (inputs/dependencies)
    const depsObj: any = isRoot ? ctx : {};
    if (!isRoot && m._config.deps) {
      for (const key in m._config.deps) {
        depsObj[key] = instance[key];
      }
    }

    // Build api object (outputs/state - full access)
    const apiObj: any = {};
    if (m._config.api) {
      for (const key in m._config.api) {
        apiObj[key] = instance[key];
      }
    }

    // Add mode groups to api for easy access to mode cases in impl
    // This allows accessing mode case instances like: api.state.winning.$color
    for (const groupName in d.modes) {
      apiObj[groupName] = instance[groupName];
    }

    // Add static features to api for easy access in impl
    // This allows accessing feature instances like: api.child.trigger
    for (const featKey in d.features) {
      const featMetadata = d.featureManagers.find((fm) => fm.key === featKey);
      if (!featMetadata || featMetadata.type === 'static') {
        // Static features are directly accessible via instance
        apiObj[featKey] = instance[featKey];
      }
    }

    // Create context object according to API_REDESIGN_PROPOSAL.md section 5.1
    const context = {
      deps: depsObj, // Inputs/Dependencies (ReadOnly views unless Writable defined)
      api: apiObj, // Outputs/State (Full access even if defined as ReadOnly for public)
      modes: managerApis.modes, // Mode managers
      features: managerApis.features, // Feature managers
      mounted, // Event<void> - Fires when the model implementation executes
    };

    // Fire mounted event when impl is called
    mounted();

    const res = (m._config.impl as any)(context);
    if (res && typeof res === 'object' && !('__LOCK__' in res)) {
      for (const key in res) {
        const val = res[key];
        const allocated = instance[key];

        if (is.store(allocated) && is.store(val) && allocated !== val) {
          sample({ source: val, target: (allocated as any)[RAW_UNIT] || (allocated as any) });
          const currentState = val.getState();
          if (currentState !== undefined) (allocated as any).setState(currentState);
        } else if (is.event(allocated) && is.event(val) && allocated !== val) {
          sample({ clock: val, target: (allocated as any)[RAW_UNIT] || (allocated as any) });
        }
        instance[key] = val;
      }
    }
  }

  // Wire features STATICALLY
  if (m._config.features) {
    for (const k in m._config.features) {
      const featInst = instance[k];
      const featDesc = d.features[k];
      const featMetadata = d.featureManagers.find((fm) => fm.key === k);
      const featOffset = offset + featDesc.offset;

      const featureDef = m._config.features[k];
      const featureModel =
        featMetadata && featMetadata.type !== 'static' ? (featureDef as any).model : featureDef;

      // Handle dynamic lifecycle (activation/reset)
      if (featMetadata && featMetadata.type !== 'static') {
        const featManager = managerApis.features[k];
        const featCtrl = (mem as any)[CONTROLLERS].get(featOffset);
        const resetEvent = createEvent();

        // WIRE RESET BEFORE LOGIC (Exit-only to allow parameter passing on Entry)
        attachReset(featDesc.descriptor, mem, featOffset, resetEvent);
        sample({
          clock: featManager.$active as Store<boolean>,
          filter: (active) => !active,
          target: resetEvent,
        });

        // Sync initial state
        if (featMetadata.initial) {
          featCtrl.activate();
        }

        // Activation logic
        sample({
          clock: featManager.$active as Store<boolean>,
          filter: (active) => active,
          target: createEffect(() => {
            if (featCtrl) featCtrl.activate();
          }),
        });

        // Deactivation logic
        sample({
          clock: featManager.$active as Store<boolean>,
          filter: (active) => !active,
          target: createEffect(() => {
            if (featCtrl) featCtrl.deactivate();
          }),
        });
      }

      // Always wire logic for features
      walkLogic(featureModel, featInst, featOffset, false, ctx, mem);
    }
  }

  // Wire modes STATICALLY
  if (m._config.modes) {
    for (const gn in m._config.modes) {
      const groupDef = m._config.modes[gn];
      const modeMetadata = d.modeManagers.find((mm) => mm.groupName === gn);
      const isLegacyMode = !modeMetadata || d.hasLegacyModes || 'source' in groupDef;

      if (isLegacyMode) {
        // Legacy modes still wired dynamically for backward compatibility
        const $source = groupDef.source(instance);
        let currentRegion: Node | null = null;
        let currentCaseName: string | null = null;
        const modeCases = groupDef.cases;

        const doSwitch = (val: any) => {
          const nextCase = groupDef.match ? groupDef.match(val) : String(val);
          if (currentCaseName === nextCase) return;
          if (currentRegion) {
            if (currentCaseName) {
              const oldDesc = d.modes[gn].cases[currentCaseName];
              const oldOffset = offset + oldDesc.offset;
              const oldCtrl = (mem as any)[CONTROLLERS].get(oldOffset);
              if (oldCtrl) oldCtrl.deactivate();

              // Purge instances to prevent memory leaks
              purgeInstances(mem, INSTANCES, oldOffset, oldDesc.descriptor.totalSize);

              // RESET old mode when exiting
              const resetEvent = createEvent();
              attachReset(oldDesc.descriptor, mem, oldOffset, resetEvent);
              resetEvent();
            }
            clearNode(currentRegion);
            currentRegion = null;
          }
          currentCaseName = nextCase;
          if (nextCase && modeCases[nextCase]) {
            const nextModel = modeCases[nextCase];
            const nextDesc = d.modes[gn].cases[nextCase];
            const caseOffset = offset + nextDesc.offset;
            const newCtrl = (mem as any)[CONTROLLERS].get(caseOffset);
            if (newCtrl) newCtrl.activate();

            // Reset state before activation for legacy modes
            const resetEvent = createEvent();
            attachReset(nextDesc.descriptor, mem, caseOffset, resetEvent);
            resetEvent();

            currentRegion = createNode();
            withRegion(currentRegion, () => {
              walkLogic(nextModel, instance[gn][nextCase], caseOffset, false, ctx, mem);
            });
          }
        };

        if (is.store($source)) {
          sample({ source: $source, target: createEffect(doSwitch) });
          doSwitch(($source as any).getState());
        } else {
          doSwitch($source);
        }
      } else {
        // Modern modes wired STATICALLY
        const modeManager = managerApis.modes[gn];
        const modeCases = groupDef;

        for (const cn in modeCases) {
          const modeCase = modeCases[cn];
          const model =
            modeCase && typeof modeCase === 'object' && 'model' in modeCase
              ? modeCase.model
              : modeCase;
          const caseDesc = d.modes[gn].cases[cn];
          const caseOffset = offset + caseDesc.offset;

          // Activation/Reset logic SETUP
          const caseCtrl = (mem as any)[CONTROLLERS].get(caseOffset);
          const caseResetEvent = createEvent();

          // WIRE RESET BEFORE LOGIC (Exit-only to allow parameter passing on Entry)
          attachReset(caseDesc.descriptor, mem, caseOffset, caseResetEvent);
          sample({
            clock: modeManager[cn].$active as Store<boolean>,
            filter: (active) => !active,
            target: caseResetEvent,
          });

          // Activation logic
          sample({
            clock: modeManager[cn].$active as Store<boolean>,
            filter: (active) => active,
            target: createEffect(() => {
              if (caseCtrl) caseCtrl.activate();
            }),
          });

          // Deactivation logic
          sample({
            clock: modeManager[cn].$active as Store<boolean>,
            filter: (active) => !active,
            target: createEffect(() => {
              if (caseCtrl) {
                caseCtrl.deactivate();
                // Purge instances to prevent memory leaks
                purgeInstances(mem, INSTANCES, caseOffset, caseDesc.descriptor.totalSize);
              }
            }),
          });

          // Recursive wiring
          walkLogic(model, instance[gn][cn], caseOffset, false, ctx, mem);
        }
      }
    }
  }
}
