import {
  clearNode,
  createNode,
  createEvent,
  createStore,
  createEffect,
  withRegion,
  is,
  sample,
  combine,
  type Store,
  type StoreWritable,
  type EventCallable,
  type Node,
  type Effect,
} from 'effector';
import type { ModelDescriptor } from './types';

// ============================================================================
// 1. SYMBOL CONSTANTS
// ============================================================================

export const INSTANCES = Symbol.for('effector-model.instances') as any as symbol;
export const CONTROLLERS = Symbol.for('apex.controllers') as any as symbol;
export const MANAGERS = Symbol.for('apex.managers') as any as symbol;
export const RAW_UNIT = Symbol.for('apex.rawUnit') as any as symbol;
export const UNREACHABLE = Symbol.for('apex.unreachable') as any as symbol;

export type InstancesCache = Map<number, Map<any, any>>;

/**
 * RuntimePanic - Error thrown when attempting to interact with a disabled model.
 */
export class RuntimePanic extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuntimePanic';
  }
}

/**
 * UnreachableStore<T> - A store that can either hold a value T or UNREACHABLE.
 */
export type UnreachableStore<T> = T | typeof UNREACHABLE;

/**
 * guardAction - Wraps an action with runtime safety checks.
 */
export function guardAction<T>(
  action: EventCallable<T>,
  ctrl: { isActive: boolean; isActiveStore: Store<boolean> },
  name: string,
): EventCallable<T> {
  const zombieEvent = createEvent();
  zombieEvent.watch(() => {
    throw new RuntimePanic(
      `⛔ ZOMBIE LOGIC DETECTED: Attempted to call action '${name}' on inactive region '${(ctrl as any).name}'.`,
    );
  });

  sample({
    clock: action,
    filter: combine(ctrl.isActiveStore, (active) => !active),
    target: zombieEvent,
  });

  return new Proxy(action, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive && !getAllowZombieAccess()) {
        throw new RuntimePanic(`Attempted to invoke action '${name}' on a disabled model`);
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
}

/**
 * guardEffect - Wraps an effect with runtime safety checks.
 */
export function guardEffect<P, D, F>(
  effect: Effect<P, D, F>,
  ctrl: { isActive: boolean; isActiveStore: Store<boolean> },
  name: string,
): Effect<P, D, F> {
  const zombieEvent = createEvent();
  zombieEvent.watch(() => {
    throw new RuntimePanic(
      `⛔ ZOMBIE LOGIC DETECTED: Attempted to call effect '${name}' on inactive region '${(ctrl as any).name}'.`,
    );
  });

  sample({
    clock: effect,
    filter: combine(ctrl.isActiveStore, (active) => !active),
    target: zombieEvent,
  });

  return new Proxy(effect, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive && !getAllowZombieAccess()) {
        throw new RuntimePanic(`Attempted to call effect '${name}' on a disabled model`);
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
}

/**
 * guardStore - Wraps a store with runtime safety checks.
 */
export function guardStore<T>(
  store: Store<T>,
  ctrl: { isActive: boolean; isActiveStore: Store<boolean>; scope?: Node },
  name: string,
): Store<UnreachableStore<T>> {
  const guarded = combine(store, ctrl.isActiveStore, (val, active) => {
    return active ? val : UNREACHABLE;
  });

  // Attach raw unit for unwrapping during impl wiring and zombie access
  (guarded as any)[RAW_UNIT] = store;

  return guarded as any;
}

/**
 * guardEvent - Wraps an event with runtime safety checks.
 */
export function guardEvent<T>(
  event: EventCallable<T>,
  ctrl: { isActive: boolean; isActiveStore: Store<boolean> },
  name: string,
): EventCallable<T> {
  const zombieEvent = createEvent();
  zombieEvent.watch(() => {
    throw new RuntimePanic(
      `⛔ ZOMBIE LOGIC DETECTED: Attempted to call event '${name}' on inactive region '${(ctrl as any).name}'.`,
    );
  });

  sample({
    clock: event,
    filter: combine(ctrl.isActiveStore, (active) => !active),
    target: zombieEvent,
  });

  return new Proxy(event, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive && !getAllowZombieAccess()) {
        throw new RuntimePanic(`Attempted to call event '${name}' on a disabled model`);
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
}

/**
 * ImplContext for enable method - includes deps for DAC verification
 */
export type ImplContextV2 = {
  deps: Record<string, any>;
};

/**
 * ManagerAPIs - The structure of manager APIs stored in memory.
 */
export type ManagerAPIs = {
  api?: Record<string, any>;
  [key: string]: any;
};

/**
 * ManagersCache - Cache storing manager APIs keyed by memory offset.
 */
export type ManagersCache = Map<number, ManagerAPIs>;

// ============================================================================
// 2. LIFECYCLE STATE VARIABLES
// ============================================================================

let CONSTRUCTION_DEPTH = 0;
let ALLOW_ZOMBIE_ACCESS = false;
let EXECUTING_CTRL: LifecycleCtrl | null = null;
let CTRL_ID_COUNTER = 0;
/** @internal */
export const _INTERNALS = ((globalThis as any).__APEX_INTERNALS__ ||= {
  isQueueProcessing: false,
  enqueueHandler: null as ((ctrl: any) => void) | null,
  drainHandler: null as (() => void) | null,
});

// ============================================================================
// 3. ZOMBIE ACCESS UTILITY
// ============================================================================

export function unsafeZombieAccess<T>(fn: () => T): T {
  console.warn(
    '[Apex] ⚠️ Using unsafeZombieAccess: Interacting with deactivated units. Associated logic is inactive.',
  );
  const prev = ALLOW_ZOMBIE_ACCESS;
  ALLOW_ZOMBIE_ACCESS = true;
  try {
    return fn();
  } finally {
    ALLOW_ZOMBIE_ACCESS = prev;
  }
}

// ============================================================================
// 4. LIFECYCLE CONTROLLER CLASS
// ============================================================================

/**
 * LifecycleCtrl - Manages four-phase lifecycle of a model.
 */
export class LifecycleCtrl {
  public isActive: boolean = false;
  /** Reactive store tracking activation state */
  public isActiveStore: StoreWritable<boolean>;

  public enable: EventCallable<void>;
  public disable: EventCallable<void>;
  public toggle: EventCallable<void>;

  public name: string;
  public id: number;
  public scope?: Node;
  // Shared scope for persistent connections (experimental)
  public sharedScope?: Node;

  public enter: EventCallable<void>;
  public exit: EventCallable<void>;
  /** @internal */
  public isRoot: boolean = false;
  private children: { ctrl: LifecycleCtrl; autoEnable: boolean }[] = [];

  private isInitialized = false;
  private implHasRun = false;
  private implFn?: () => void;
  /** @internal */
  public implContext?: ImplContextV2;
  private memory?: any[];
  private offset?: number;
  public descriptor?: ModelDescriptor;
  private managersCache?: Map<number, any>;
  private cleanups: (() => void)[] = [];
  /** Mounted event callback - called on every enable after impl runs */
  public mounted?: () => void;
  /** Deferred destruction timer - to allow in-flight updates to complete */
  private destroyTimer?: ReturnType<typeof queueMicrotask>;
  /** Flag to control whether sample connections can be created during impl */
  private allowSampleCreation = true;

  /** Allow factory to temporarily disable sample creation for initial sweep */
  public setAllowSampleCreation(allow: boolean): void {
    this.allowSampleCreation = allow;
  }

  /** @internal */
  public setActivated = createEvent<boolean>({ name: 'setActivated' });
  /** @internal */
  public internalReset = createEvent<void>({ name: 'internalReset' });
  /** @internal */
  public teardownTrigger = createEvent<void>({ name: 'teardownTrigger' });

  constructor(name: string, active = false) {
    this.id = ++CTRL_ID_COUNTER;
    this.name = `${name}#${this.id}`;
    this.isActive = active;
    this.isActiveStore = createStore(active, {
      name: `${this.name}.$active`,
      sid: `apex:${this.name}:$active:${this.id}`,
    });
    this.isActiveStore.on(this.setActivated, (_, v) => {
      // console.log(`[Lifecycle] ${name}.$active -> ${v}`);
      return v;
    });

    this.enable = createEvent({ name: `${this.name}.enable` });
    this.disable = createEvent({ name: `${this.name}.disable` });
    this.toggle = createEvent({ name: `${this.name}.toggle` });

    // Reactive wiring for internal engine logic
    const cmdEnable = createEvent<void>();
    const cmdDisable = createEvent<void>();
    const cmdToggle = createEvent<void>();

    cmdEnable.watch(() => this.engineEnable());
    cmdDisable.watch(() => this.engineDisable());
    cmdToggle.watch(() => {
      if (this.isActive) this.engineDisable();
      else this.engineEnable(true);
    });

    // v2.0 Loud Error: Guard activation with DAC verification
    this.enable.watch(() => {
      if (!this.isActive) this.verifyDependenciesActive(this.implContext?.deps || {});
    });

    sample({ clock: this.enable, target: cmdEnable });
    sample({ clock: this.disable, target: cmdDisable });
    sample({ clock: this.toggle, target: cmdToggle });

    // Scope-aware state updates
    // Note: internalReset is called synchronously in engineEnable, not here,
    // to avoid race conditions with mounted() callbacks
    sample({ clock: this.enable, fn: () => true, target: this.setActivated });
    // Note: setActivated(false) is called synchronously in engineDisable, not via sample
    // teardownTrigger() is deferred in engineDisable to prevent zombie samples
    sample({ clock: this.disable, fn: () => false, target: this.setActivated });

    this.enter = createEvent({ name: `${name}.enter` });
    this.exit = createEvent({ name: `${name}.exit` });
  }

  public activate(): void {
    if (this.isActive) return;
    this.isActive = true;
    this.setActivated(true);
    this.enter();
  }

  public deactivate(): void {
    if (!this.isActive) return;
    this.isActive = false;
    this.setActivated(false);
    this.exit();
  }

  public attachImpl(
    implFn: () => void,
    implContext: ImplContextV2,
    memory: any[],
    offset: number,
    descriptor: ModelDescriptor,
    managersCache: Map<number, any>,
    sharedDeps: Set<string> = new Set(),
  ): void {
    this.implFn = implFn;
    this.implContext = implContext;
    this.memory = memory;
    this.offset = offset;
    this.descriptor = descriptor;
    this.managersCache = managersCache;
    // Store sharedDeps for wireImpl to know which deps are shared
    (this.implContext as any)._sharedDeps = sharedDeps;
  }

  /** @internal */
  public engineEnable(force = false): void {
    // console.log(`[Lifecycle] engineEnable for ${this.name}, force=${force}, init=${this.isInitialized}, active=${this.isActive}`);
    // If already active AND initialized, we don't need to do anything.
    // If active but NOT initialized (e.g. started active), we must proceed to run impl.
    if (this.isActive && this.isInitialized && !force) return;

    if (!force && _INTERNALS.isQueueProcessing && _INTERNALS.enqueueHandler) {
      _INTERNALS.enqueueHandler(this);
      return;
    }

    if (
      !this.implFn ||
      !this.implContext ||
      !this.descriptor ||
      !this.memory ||
      !this.managersCache
    ) {
      this.activate();
      return;
    }

    if (this.implContext) {
      this.verifyDependenciesActive(this.implContext.deps);
    }
    this.isActive = true;
    const isFirstTime = !this.isInitialized;
    this.isInitialized = true;

    if (!this.scope) {
      this.scope = createNode();
    }

    // Signal activation BEFORE running impl logic
    this.setActivated(true);
    this.internalReset();

    const prevProcessing = _INTERNALS.isQueueProcessing;
    _INTERNALS.isQueueProcessing = true;
    try {
      withRegion(this.scope!, () => {
        setConstructionDepth(getConstructionDepth() + 1);
        const prevCtrl = EXECUTING_CTRL;
        EXECUTING_CTRL = this;
        try {
          if (!this.implHasRun && this.allowSampleCreation) {
            // console.log(`[Lifecycle] Running implFn for ${this.name}`);
            this.implFn!();
            this.implHasRun = true;
          }
          // Call mounted after impl runs (or on re-enable if impl already ran)
          // This allows models to recalculate state when re-enabled
          if (this.mounted) {
            this.mounted();
          }
        } finally {
          setConstructionDepth(getConstructionDepth() - 1);
          EXECUTING_CTRL = prevCtrl;
        }
      });
    } finally {
      _INTERNALS.isQueueProcessing = prevProcessing;
      if (!_INTERNALS.isQueueProcessing && _INTERNALS.drainHandler) {
        _INTERNALS.drainHandler();
      }
    }

    this.enableChildren(this.descriptor, this.managersCache, this.offset!);
    for (const { ctrl, autoEnable } of this.children) {
      if (autoEnable) ctrl.enable();
    }

    this.enter();
  }

  /** @internal */
  public engineDisable(): void {
    // console.log(`[Lifecycle] engineDisable for ${this.name}`);
    if (!this.isActive) return;
    this.isActive = false; // Immediate protection

    // Signal deactivation immediately (synchronous)
    // This ensures $active store is updated right away for UI reactivity
    this.setActivated(false);

    // Cancel any pending destruction from previous disable
    if (this.destroyTimer) {
      // queueMicrotask cannot be cancelled, but we track it to prevent double-cleanup
      this.destroyTimer = undefined;
    }

    // Disable children synchronously - they should also signal deactivation immediately
    // This ensures the entire hierarchy shows as inactive right away
    this.disableChildren();

    // Schedule deferred destruction to allow in-flight updates to complete
    this.destroyTimer = queueMicrotask(() => {
      // Check if model was re-enabled before microtask ran
      if (this.isActive) {
        // Re-enabled, abort destruction - new enable will handle setup
        return;
      }

      // Now safe to destroy - all queued updates completed
      // 1. PHYSICAL DESTRUCTION: Clear all internal wiring
      if (this.scope) {
        clearNode(this.scope);
        this.scope = undefined;
      }
      this.implHasRun = false;

      // 2. Set stores to UNREACHABLE (safe now - no internal wiring to react)
      this.teardownTrigger();

      if (this.memory && this.offset !== undefined) {
        const cache = (this.memory as any)[INSTANCES] as InstancesCache;
        if (cache) {
          cache.delete(this.offset);
        }
      }

      for (const cleanup of this.cleanups) {
        try {
          cleanup();
        } catch (e) {
          console.error(`[Apex] Cleanup error in '${this.name}':`, e);
        }
      }
      this.cleanups = [];

      this.exit();
    });
  }

  public addChild(child: LifecycleCtrl, autoEnable = true): void {
    if (this.children.some((c) => c.ctrl === child)) return;
    this.children.push({ ctrl: child, autoEnable });
  }

  public registerCleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  /**
   * Fully destroy the controller and its connections.
   */
  public destroy(): void {
    if (this.scope) {
      clearNode(this.scope);
      this.scope = undefined;
    }
    this.isActive = false;
    this.isInitialized = false;
  }

  /** @internal */
  public verifyDependenciesActive(deps: Record<string, any>): void {
    const requiredDeps = this.descriptor?.props
      ? Object.entries(this.descriptor.props)
          .filter(([_, p]) => p.isDep && !p.optional)
          .map(([name]) => name)
      : [];

    for (const reqDep of requiredDeps) {
      if (!(reqDep in deps) || !deps[reqDep]) {
        throw new Error(
          `DependencyActivationError: Dependency '${reqDep}' is missing or inactive.`,
        );
      }
    }

    for (const [depName, dep] of Object.entries(deps)) {
      if (!dep) continue;

      const dctrl = dep.ctrl || dep._ctrl || (dep instanceof LifecycleCtrl ? dep : null);
      if (dctrl && typeof dctrl === 'object' && 'isActive' in dctrl) {
        // v2.0 DAC: A dependency is valid only if it is already active and external to this model.
        // If dctrl === this, it means the dependency was not injected and we are using a local fallback.
        // Optional dependencies are allowed to remain local or inactive.
        const isOptional = this.descriptor?.props?.[depName]?.optional;

        // Only throw if dependency is required (non-optional) and inactive
        if (!isOptional && !dctrl.isActive) {
          throw new Error(`DependencyActivationError: Dependency '${depName}' is inactive.`);
        }
      }
    }
  }

  private enableChildren(
    descriptor: ModelDescriptor,
    managersCache: Map<number, any>,
    offset: number,
  ): void {}

  private disableChildren(): void {
    for (const { ctrl } of this.children) {
      // Use engineDisable directly to ensure synchronous deactivation
      ctrl.engineDisable();
    }
  }
}

/**
 * safeUnit - Wraps Effector units with runtime zombie protection.
 */
export function safeUnit<T extends Record<string | symbol, any>>(
  unit: T,
  ctrl: LifecycleCtrl,
  isBi = false,
): T {
  return new Proxy(unit, {
    get(target, prop, receiver) {
      if (prop === RAW_UNIT) {
        let current = target;
        // Limit recursion depth to prevent infinite loops from circular references
        let depth = 0;
        while (current[RAW_UNIT] && depth < 10) {
          current = current[RAW_UNIT];
          depth++;
        }
        return current;
      }
      if (prop === 'getState' && is.store(target)) {
        return (scope?: any) => {
          const active = scope ? scope.getState(ctrl.isActiveStore) : ctrl.isActive;

          if (!active && !ALLOW_ZOMBIE_ACCESS && CONSTRUCTION_DEPTH === 0) {
            throw new RuntimePanic(
              `⛔ ZOMBIE ACCESS DETECTED: Attempted to read store state from inactive region '${ctrl.name}'. Use unsafeZombieAccess() if this is intentional.`,
            );
          }

          return scope ? scope.getState(target) : target.getState();
        };
      }
      if (prop === 'ctrl') return ctrl;

      const effectorProps = [
        'kind',
        'graphite',
        'family',
        'sid',
        'shortName',
        'defaultState',
        'updates',
        'subscription',
        'state',
        'composite',
        'stateRef',
        'ownerGetter',
        'interop',
      ];

      if (typeof prop === 'symbol' || (typeof prop === 'string' && effectorProps.includes(prop))) {
        return Reflect.get(target, prop, target);
      }

      // v2.0: Stores return UNREACHABLE when inactive
      if (prop === 'getState' && is.store(target) && !ctrl.isActive && !ALLOW_ZOMBIE_ACCESS) {
        return () => UNREACHABLE;
      }

      if (prop === 'targetable') {
        // v2.0: Stores and Events are read-only (not targetable) in public API
        // unless they are Actions or Effects (direction: 'bi')
        if (isBi) return Reflect.get(target, prop, target);
        return false;
      }

      const val = Reflect.get(target, prop, target);
      if (typeof val === 'function' && !is.unit(val)) {
        const bound = val.bind(target);
        // v2.0: Wrap .map() and .prepend() to handle UNREACHABLE propagation
        if (prop === 'map' || prop === 'prepend') {
          return (fn: Function, ...args: any[]) => {
            return bound(
              (v: any) => {
                if (v === UNREACHABLE) return UNREACHABLE;
                return fn(v);
              },
              ...args,
            );
          };
        }
        return bound;
      }
      return val;
    },
    apply(target, _thisArg, args) {
      // Proxy-level protection remains as secondary defense for direct unit calls
      if (!ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        throw new RuntimePanic(
          `⛔ ZOMBIE LOGIC DETECTED: Attempted to call a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.apply(target as any, target, args);
    },
  });
}

export function getConstructionDepth() {
  return CONSTRUCTION_DEPTH;
}

export function setConstructionDepth(depth: number) {
  CONSTRUCTION_DEPTH = depth;
}

export function getAllowZombieAccess() {
  return ALLOW_ZOMBIE_ACCESS;
}

export function getExecutingCtrl() {
  return EXECUTING_CTRL;
}
