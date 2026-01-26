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
} from './types';
import type { Generic, T_MARKER } from './mapper';
import {
  INSTANCES,
  CONTROLLERS,
  createLifecycleCtrl,
  safeUnit,
  setConstructionDepth,
  attachReset,
  resetMemoryState,
} from './lifecycle';

// ============================================================================
// FACTORY & INSTANCE LOGIC
// ============================================================================

/**
 * create - Factory function for instantiating model instances.
 *
 * This function performs two phases of model construction:
 * - Phase 1: Allocation & Hydration (walkAlloc) - Creates and initializes all units
 * - Phase 2: Logic Wiring (walkLogic) - Connects implementation logic and sets up modes
 *
 * Supports two calling patterns:
 * - Legacy: create(model, overrides)
 * - Modern: create({ model, context, props })
 *
 * @param optionsOrModel - Either the model definition (legacy) or CreateOptions object (modern)
 * @param legacyOverrides - Optional overrides for legacy calling pattern
 * @returns An instance of the model with all properties and logic wired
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
  let context: any = {};

  const legacyOverridesArg = args[0];

  // Support both create(model, overrides) and create({ model, context, props })
  if (
    typeof optionsOrModel === 'object' &&
    optionsOrModel !== null &&
    'model' in optionsOrModel
  ) {
    // Modern calling pattern: create({ model, context, props })
    modelDef = optionsOrModel.model;
    context = optionsOrModel.context || {};
    props = optionsOrModel.props || {};
  } else if (
    typeof optionsOrModel === 'object' &&
    optionsOrModel !== null &&
    '_config' in optionsOrModel
  ) {
    // Legacy calling pattern: create(model, overrides)
    modelDef = optionsOrModel;
    props = legacyOverridesArg || {};
  } else {
    // Fallback
    modelDef = optionsOrModel;
    props = {};
    context = {};
  }

  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = {};
  (mem as any)[CONTROLLERS] = new Map<number, any>();
  const rootCtrl = createLifecycleCtrl('root', true);
  (mem as any)[CONTROLLERS].set(0, rootCtrl);

  const inst = new desc.AccessorClass(mem, 0, rootCtrl);

  try {
    setConstructionDepth(1);
    walkAlloc(modelDef, 0, props, rootCtrl, mem);
    walkLogic(modelDef, inst, 0, true, context, mem);
  } finally {
    setConstructionDepth(0);
  }

  return inst as any;
}

// ============================================================================
// PHASE 1: ALLOCATION & HYDRATION
// ============================================================================

/**
 * walkAlloc - Phase 1: Allocation & Hydration
 *
 * Walks through the model descriptor and allocates memory for all properties,
 * features, and modes. Creates stores, events, effects, and primitive values.
 * Wraps units in safeUnit for zombie protection.
 *
 * @param m - The model definition
 * @param offset - The base offset in memory for this model
 * @param overrides - Override values for properties
 * @param ctrl - The lifecycle controller for this region
 * @param mem - The shared memory array
 */
function walkAlloc(
  m: Model,
  offset: number,
  overrides: any,
  ctrl: any,
  mem: any[],
): void {
  const d = m.$descriptor;

  // Register controller for this region start (crucial for Accessor lookup)
  (mem as any)[CONTROLLERS].set(offset, ctrl);

  // Allocate props
  for (const k in d.props) {
    const f = d.props[k];
    const val = overrides?.[k];
    let initial: any;

    if (f.kind === 'store' || f.kind === 'array') {
      initial =
        val !== undefined
          ? is.unit(val)
            ? val
            : createStore(val)
          : createStore(f.initial ?? null);
      // Wrap stores in safeUnit for zombie protection
      if (is.store(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'event') {
      initial = val || createEvent();
      // Wrap events in safeUnit for zombie protection
      if (is.event(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else if (f.kind === 'effect') {
      initial = val || createEffect();
      // Wrap effects in safeUnit for zombie protection
      if (is.effect(initial)) {
        initial = safeUnit(initial, ctrl);
      }
    } else {
      // Primitive values (val, derived)
      initial = val !== undefined ? val : f.initial;
    }

    mem[offset + f.offset] = initial;
  }

  // Allocate features (share parent lifecycle)
  if (m._config.features) {
    for (const k in d.features) {
      walkAlloc(
        m._config.features[k],
        offset + d.features[k].offset,
        overrides?.[k],
        ctrl, // Features share parent lifecycle
        mem,
      );
    }
  }

  // Allocate modes (each case has its own lifecycle)
  if (m._config.modes) {
    for (const gn in d.modes) {
      for (const cn in d.modes[gn].cases) {
        const caseOffset = offset + d.modes[gn].cases[cn].offset;
        // Modes have their own lifecycle - initially inactive
        const caseCtrl = createLifecycleCtrl(`${gn}.${cn}`, false);

        walkAlloc(
          m._config.modes[gn].cases[cn],
          caseOffset,
          overrides?.[gn]?.[cn],
          caseCtrl,
          mem,
        );
      }
    }
  }
}

// ============================================================================
// PHASE 2: LOGIC WIRING
// ============================================================================

/**
 * walkLogic - Phase 2: Logic Wiring
 *
 * Walks through the model and wires up implementation logic.
 * Handles mode switching with proper lifecycle management using
 * effector regions for automatic cleanup.
 *
 * @param m - The model definition
 * @param instance - The model instance
 * @param offset - The base offset in memory for this model
 * @param isRoot - Whether this is the root model (receives context)
 * @param ctx - The context object for the root model
 * @param mem - The shared memory array
 */
function walkLogic(
  m: Model,
  instance: any,
  offset: number,
  isRoot: boolean,
  ctx: any,
  mem: any[],
): void {
  const d = m.$descriptor;

  // Execute implementation function and assign results to instance
  if (m._config.impl) {
    const args = isRoot
      ? [instance, { context: ctx }]
      : [instance, { context: {} }];

    const res = (m._config.impl as any)(...args);
    if (res && typeof res === 'object' && !('__LOCK__' in res)) {
      Object.assign(instance, res);
    }
  }

  // Wire feature implementations
  if (m._config.features) {
    for (const k in m._config.features) {
      const featInst = instance[k];
      walkLogic(
        m._config.features[k],
        featInst,
        offset + d.features[k].offset,
        false,
        ctx,
        mem,
      );
    }
  }

  // Wire mode implementations with lifecycle management
  if (m._config.modes) {
    for (const gn in m._config.modes) {
      const groupDef = m._config.modes[gn];
      const $source = groupDef.source(instance);

      // Common logic for both dynamic (store) and static sources
      let currentRegion: Node | null = null;
      let currentCaseName: string | null = null;
      const modeCases = groupDef.cases;

      // Helper function to determine which case is active
      const getCaseName = (val: any): string | null => {
        if (groupDef.match) return groupDef.match(val);
        const strVal = String(val);
        if (strVal in groupDef.cases) return strVal;
        return null;
      };

      // Create reset events for each mode case
      const caseResetEvents: Record<string, EventCallable<void>> = {};
      for (const cn in modeCases) {
        caseResetEvents[cn] = createEvent();
        const cDesc = d.modes[gn].cases[cn];
        attachReset(
          cDesc.descriptor,
          mem,
          offset + cDesc.offset,
          caseResetEvents[cn],
        );
      }

      // Function to switch between mode cases
      const doSwitch = (val: any) => {
        const nextCase = getCaseName(val);
        if (currentCaseName === nextCase) return;

        // Deactivate old region
        if (currentRegion) {
          if (currentCaseName) {
            if (caseResetEvents[currentCaseName]) {
              caseResetEvents[currentCaseName]();
            }
            // DEACTIVATE OLD REGION
            const oldDesc = d.modes[gn].cases[currentCaseName];
            const oldOffset = offset + oldDesc.offset;
            const oldCtrl = (mem as any)[CONTROLLERS].get(oldOffset);
            if (oldCtrl) oldCtrl.deactivate();
          }

          clearNode(currentRegion);
          currentRegion = null;
        }

        currentCaseName = nextCase;

        // Activate new region
        if (nextCase && modeCases[nextCase]) {
          const nextModel = modeCases[nextCase];
          const nextDesc = d.modes[gn].cases[nextCase];
          const caseInstance = instance[gn][nextCase];
          const caseOffset = offset + nextDesc.offset;

          // ACTIVATE NEW REGION
          const newCtrl = (mem as any)[CONTROLLERS].get(caseOffset);
          if (newCtrl) newCtrl.activate();

          if (caseResetEvents[nextCase]) caseResetEvents[nextCase]();

          // Create new region and wire logic within it
          currentRegion = createNode();
          withRegion(currentRegion, () => {
            walkLogic(nextModel, caseInstance, caseOffset, false, ctx, mem);
          });
        }
      };

      if (is.store($source)) {
        // DYNAMIC SOURCE: Handle reactive switching
        // Create effect for mode switching
        const switchFx = createEffect(doSwitch);

        // Sample source to trigger mode switching
        sample({
          source: $source,
          target: switchFx,
        });

        // Sync initial state
        doSwitch(($source as any).getState());
      } else {
        // STATIC SOURCE: Handle initial setup only
        // Since the source is static, we only need to activate the correct case once.
        doSwitch($source);
      }
    }
  }
}
