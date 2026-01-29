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
} from './types';
import type { Generic, T_MARKER } from './mapper';
import {
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  type InstancesCache,
  type ManagersCache,
  createLifecycleCtrl,
  safeUnit,
  setConstructionDepth,
  attachReset,
  resetMemoryState,
  purgeInstances,
} from './lifecycle';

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

  const legacyOverridesArg = args[0];

  if (typeof optionsOrModel === 'object' && optionsOrModel !== null && 'model' in optionsOrModel) {
    modelDef = optionsOrModel.model;
    deps = optionsOrModel.deps || {};
    props = optionsOrModel.props || {};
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
    walkAlloc(modelDef, 0, props, rootCtrl, mem);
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

    manager[caseName] = {
      $active,
      enter,
      exit,
      changed,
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

  return {
    $active,
    enable,
    disable,
    toggle,
    changed,
  };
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

// ============================================================================
// PHASE 1: ALLOCATION & HYDRATION
// ============================================================================

function walkAlloc(m: Model, offset: number, overrides: any, ctrl: any, mem: any[]): void {
  const d = m.$descriptor;
  (mem as any)[CONTROLLERS].set(offset, ctrl);

  // Allocate props
  for (const k in d.props) {
    const f = d.props[k];
    const val = overrides?.[k];
    let initial: any;

    if (f.kind === 'store' || f.kind === 'array' || f.kind === 'derived') {
      initial =
        val !== undefined
          ? is.unit(val)
            ? val
            : createStore(val)
          : createStore(f.initial ?? null);
      if (is.store(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'event') {
      initial = val || createEvent();
      if (is.event(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'effect') {
      initial = val || createEffect();
      if (is.effect(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else {
      initial = val !== undefined ? val : f.initial;
    }

    mem[offset + f.offset] = initial;
  }

  // Allocate features
  if (m._config.features) {
    for (const k in d.features) {
      const featMetadata = d.featureManagers.find(fm => fm.key === k);
      const isStatic = !featMetadata || featMetadata.type === 'static';
      const featCtrl = isStatic ? ctrl : createLifecycleCtrl(`feature.${k}`, isStatic);
      
      const featureDef = m._config.features[k];
      const featureModel = (featMetadata && featMetadata.type !== 'static')
        ? (featureDef as any).model
        : featureDef;
      
      walkAlloc(featureModel, offset + d.features[k].offset, overrides?.[k], featCtrl, mem);
    }
  }

  // Allocate modes
  if (m._config.modes) {
    for (const gn in d.modes) {
      const groupConfig = m._config.modes[gn];
      const isLegacy = !d.modeManagers.find(mm => mm.groupName === gn);

      for (const cn in d.modes[gn].cases) {
        const caseOffset = offset + d.modes[gn].cases[cn].offset;
        const caseCtrl = createLifecycleCtrl(`${gn}.${cn}`, false);
        
        const modeCase = isLegacy ? (groupConfig as any).cases[cn] : (groupConfig as any)[cn];
        const model = (modeCase && typeof modeCase === 'object' && 'model' in modeCase)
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
    managerApis.modes[modeMetadata.groupName] = createModeManager(modeMetadata, ctrl);
  }

  // Create feature manager APIs
  for (const featureMetadata of d.featureManagers) {
    if (featureMetadata.type === 'dynamic') {
      managerApis.features[featureMetadata.key] = createFeatureManager(featureMetadata, ctrl);
    } else if (featureMetadata.type === 'reactive') {
      const featureDef = m._config.features?.[featureMetadata.key];
      if (featureDef && typeof featureDef === 'object' && '$control' in featureDef) {
        const $control = (featureDef as any).$control;
        managerApis.features[featureMetadata.key] = {
          $active: $control,
          changed: createEvent<{ from: boolean; to: boolean }>(),
        };
      }
    }
  }

  // Store manager APIs in memory
  (mem as any)[MANAGERS].set(offset, managerApis);

  // Execute impl
  if (m._config.impl) {
    const depsObj: any = isRoot ? ctx : {};
    if (!isRoot && m._config.deps) {
      for (const key in m._config.deps) {
        depsObj[key] = instance[key];
      }
    }

    const res = (m._config.impl as any)(instance, { deps: depsObj, ...managerApis });
    if (res && typeof res === 'object' && !('__LOCK__' in res)) {
      for (const key in res) {
        const val = res[key];
        const allocated = instance[key];
        
        if (is.store(allocated) && is.store(val) && allocated !== val) {
          console.log(`[Apex] Bonding store '${key}': allocated.isUnit=${is.unit(allocated)}, val.isUnit=${is.unit(val)}`);
          sample({ source: val, target: allocated as any });
          const currentState = val.getState();
          if (currentState !== undefined) (allocated as any).setState(currentState);
        } else if (is.event(allocated) && is.event(val) && allocated !== val) {
          console.log(`[Apex] Bonding event '${key}': allocated.isUnit=${is.unit(allocated)}, val.isUnit=${is.unit(val)}`);
          sample({ clock: val, target: allocated as any });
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
      const featMetadata = d.featureManagers.find(fm => fm.key === k);
      const featOffset = offset + featDesc.offset;
      
      const featureDef = m._config.features[k];
      const featureModel = (featMetadata && featMetadata.type !== 'static')
        ? (featureDef as any).model
        : featureDef;

      // Always wire logic for features up front
      walkLogic(featureModel, featInst, featOffset, false, ctx, mem);

      // Handle dynamic lifecycle (activation/reset)
      if (featMetadata && featMetadata.type !== 'static') {
        const featManager = managerApis.features[k];
        const featCtrl = (mem as any)[CONTROLLERS].get(featOffset);
        const resetEvent = createEvent();
        attachReset(featDesc.descriptor, mem, featOffset, resetEvent);

        sample({
          clock: featManager.$active as Store<boolean>,
          target: createEffect((active: boolean) => {
            if (active) {
              if (featCtrl) featCtrl.activate();
              resetEvent();
            } else {
              if (featCtrl) featCtrl.deactivate();
            }
          }),
        });
      }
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
          const model = (modeCase && typeof modeCase === 'object' && 'model' in modeCase)
            ? modeCase.model
            : modeCase;
          const caseDesc = d.modes[gn].cases[cn];
          const caseOffset = offset + caseDesc.offset;
          
          // Apply injection UP FRONT
          const injectConfig = d.injectConfigs.find(ic => ic.modeGroup === gn && ic.caseName === cn);
          if (injectConfig) {
            applyInjection(injectConfig.injectFn, instance, caseDesc.descriptor, mem, caseOffset);
          }

          // Recursive wiring
          walkLogic(model, instance[gn][cn], caseOffset, false, ctx, mem);

          // Activation/Reset logic
          const caseCtrl = (mem as any)[CONTROLLERS].get(caseOffset);
          const caseResetEvent = createEvent();
          attachReset(caseDesc.descriptor, mem, caseOffset, caseResetEvent);

          sample({
            clock: modeManager[cn].$active as Store<boolean>,
            target: createEffect((active: boolean) => {
              if (active) {
                if (caseCtrl) caseCtrl.activate();
                caseResetEvent();
              } else {
                if (caseCtrl) caseCtrl.deactivate();
              }
            }),
          });
        }
      }
    }
  }
}
