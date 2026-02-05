import {
  clearNode,
  createNode,
  createEvent,
  createStore,
  createEffect,
  withRegion,
  is,
  sample,
  type Store,
  type StoreWritable,
  type EventCallable,
  type Node,
} from 'effector';
import type { ModelDescriptor } from './types';

// ============================================================================
// 1. SYMBOL CONSTANTS
// ============================================================================

export const INSTANCES = Symbol.for('effector-model.instances');
export const CONTROLLERS = Symbol.for('apex.controllers');
export const MANAGERS = Symbol.for('apex.managers');
export const RAW_UNIT = Symbol.for('apex.rawUnit');
export const UNREACHABLE = Symbol.for('apex.unreachable');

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
 * SetupContext for enable method - includes deps for DAC verification
 */
export type SetupContextV2 = {
  deps: Record<string, any>;
};

/**
 * ManagerAPIs - The structure of manager APIs stored in memory.
 */
export type ManagerAPIs = {
  modes: Record<string, any>;
  features: Record<string, any>;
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
  
  /** Source of truth events for v2.0 */
  public enable: EventCallable<void>;
  public disable: EventCallable<void>;
  public toggle: EventCallable<void>;

  public name: string;
  public id: number;
  public scope?: Node;
  public enter: EventCallable<void>;
  public exit: EventCallable<void>;
  private children: LifecycleCtrl[] = [];

  private setupFn?: () => void;
  private setupContext?: SetupContextV2;
  private memory?: any[];
  private offset?: number;
  private descriptor?: ModelDescriptor;
  private managersCache?: Map<number, any>;
  private outputStores: StoreWritable<any>[] = [];
  private cleanups: (() => void)[] = [];

  private setActivated = createEvent<boolean>();
  private internalReset = createEvent<void>();
  private teardownTrigger = createEvent<void>();

  constructor(name: string) {
    this.id = ++CTRL_ID_COUNTER;
    this.name = `${name}#${this.id}`;
    this.isActiveStore = (createStore as any)(false, { name: `${this.name}.$active` });
    this.isActiveStore.on(this.setActivated, (_, v) => v);

    const rawEnable = (createEvent as any)({ name: `${this.name}.enable` });
    const rawDisable = (createEvent as any)({ name: `${this.name}.disable` });
    const rawToggle = (createEvent as any)({ name: `${this.name}.toggle` });

    // Synchronous wrappers for error propagation from direct calls
    this.enable = Object.assign((p: any) => {
      this.engineEnable();
      return rawEnable(p);
    }, rawEnable);

    this.disable = Object.assign((p: any) => {
      this.engineDisable();
      return rawDisable(p);
    }, rawDisable);

    this.toggle = Object.assign((p: any) => {
      if (this.isActive) this.engineDisable(); else this.engineEnable();
      return rawToggle(p);
    }, rawToggle);

    // Reactive wiring for internal engine logic
    const fxEnable = createEffect(() => this.engineEnable());
    const fxDisable = createEffect(() => this.engineDisable());
    const fxToggle = createEffect(() => { if (this.isActive) this.engineDisable(); else this.engineEnable(); });

    (sample as any)({ clock: rawEnable, target: fxEnable });
    (sample as any)({ clock: rawDisable, target: fxDisable });
    (sample as any)({ clock: rawToggle, target: fxToggle });

    this.enter = (createEvent as any)({ name: `${name}.enter` });
    this.exit = (createEvent as any)({ name: `${name}.exit` });
  }

  public activate(): void {
    if (this.isActive) return;
    this.isActive = true;
    this.setActivated(true);
    (this.enter as any)();
  }

  public deactivate(): void {
    if (!this.isActive) return;
    this.isActive = false;
    this.setActivated(false);
    (this.exit as any)();
  }

  public attachSetup(
    setupFn: () => void,
    setupContext: SetupContextV2,
    memory: any[],
    offset: number,
    descriptor: ModelDescriptor,
    managersCache: Map<number, any>,
  ): void {
    this.setupFn = setupFn;
    this.setupContext = setupContext;
    this.memory = memory;
    this.offset = offset;
    this.descriptor = descriptor;
    this.managersCache = managersCache;
  }

  /** @internal */
  public engineEnable(force = false): void {
    if (this.isActive) return;

    if (!force && _INTERNALS.isQueueProcessing && _INTERNALS.enqueueHandler) {
      _INTERNALS.enqueueHandler(this);
      return;
    }

    if (!this.setupFn || !this.setupContext || !this.descriptor || !this.memory || !this.managersCache) {
      this.activate();
      return;
    }

    this.verifyDependenciesActive(this.setupContext.deps);
    
    this.isActive = true; 
    this.scope = createNode();

    this.internalReset();
    resetMemoryState(this.descriptor, this.memory, this.offset!);

    withRegion(this.scope!, () => {
      setConstructionDepth(getConstructionDepth() + 1);
      const prevCtrl = EXECUTING_CTRL;
      EXECUTING_CTRL = this;
      try {
        this.setupFn!();
      } finally {
        setConstructionDepth(getConstructionDepth() - 1);
        EXECUTING_CTRL = prevCtrl;
      }
    });

    this.enableChildren(this.descriptor, this.managersCache, this.offset!);
    for (const child of this.children) {
      child.enable();
    }

    this.setActivated(true);
    (this.enter as any)();
  }

  private engineDisable(): void {
    if (!this.isActive) return;
    this.isActive = false; // Immediate protection

    this.teardownTrigger();
    this.flushToUnreachable();

    this.disableChildren();

    for (const cleanup of this.cleanups) {
      try {
        cleanup();
      } catch (e) {
        console.error(`[Apex] Cleanup error in '${this.name}':`, e);
      }
    }
    this.cleanups = [];

    if (this.scope) {
      clearNode(this.scope);
      this.scope = undefined;
    }

    this.setActivated(false);
    (this.exit as any)();
  }

  public registerOutputStore(store: StoreWritable<any>): void {
    this.outputStores.push(store);
  }

  public addChild(child: LifecycleCtrl): void {
    if (this.children.includes(child)) return;
    this.children.push(child);
  }

  public registerCleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  private verifyDependenciesActive(deps: Record<string, any>): void {
    for (const [depName, dep] of Object.entries(deps)) {
      if (!dep) continue;
      
      const dctrl = (dep as any).ctrl || (dep as any)._ctrl || (dep instanceof LifecycleCtrl ? dep : null);
      if (dctrl && typeof dctrl === 'object' && 'isActive' in dctrl) {
        if (!dctrl.isActive) {
          throw new Error(`DependencyActivationError: Dependency '${depName}' is inactive.`);
        }
      }
    }
  }

  private flushToUnreachable(): void {
    unsafeZombieAccess(() => {
      for (const store of this.outputStores) {
        const rawStore = (store as any)?.[RAW_UNIT] || store;
        if (is.store(rawStore)) {
           (rawStore as any).setState(UNREACHABLE);
        }
      }
    });
  }

  private enableChildren(descriptor: ModelDescriptor, managersCache: Map<number, any>, offset: number): void {
    for (const featureKey in descriptor.features) {
      const featureMeta = descriptor.features[featureKey];
      const featureOffset = offset + featureMeta.offset;
      const managers = managersCache.get(featureOffset);

      if (managers?.features?.[featureKey]) {
        const featureCtrl = managers.features[featureKey].ctrl;
        const $control = managers.features[featureKey].$control;
        
        if (featureCtrl instanceof LifecycleCtrl) {
          if ($control) {
            (sample as any)({
              clock: $control,
              filter: (v: boolean) => v && !featureCtrl.isActive,
              target: featureCtrl.enable,
            });
            (sample as any)({
              clock: $control,
              filter: (v: boolean) => !v && featureCtrl.isActive,
              target: featureCtrl.disable,
            });
          } else {
            const fm = descriptor.featureManagers.find((fm) => fm.key === featureKey);
            const initialState = fm?.type === 'static' || (fm?.type === 'dynamic' && (fm as any).initial);
            if (initialState) featureCtrl.enable();
          }
        }
      }
    }
  }

  private disableChildren(): void {
    for (const child of this.children) {
      child.disable();
    }
  }
}

/**
 * safeUnit - Wraps Effector units with runtime zombie protection.
 */
export function safeUnit<T extends object>(unit: T, ctrl: LifecycleCtrl): T {
  return new Proxy(unit, {
    get(target, prop, receiver) {
      if (prop === RAW_UNIT) return target;
      if (prop === 'ctrl') return ctrl;
      
      const effectorProps = [
        'kind', 'graphite', 'family', 'sid', 'shortName', 'defaultState', 
        'updates', 'subscription', 'state', 'targetable', 'composite',
        'stateRef', 'ownerGetter', 'interop'
      ];
      
      if (typeof prop === 'symbol' || (typeof prop === 'string' && effectorProps.includes(prop))) {
        return Reflect.get(target, prop, target);
      }

      if (CONSTRUCTION_DEPTH === 0 && !ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        if (prop === 'getState') {
          return () => UNREACHABLE;
        }

        const allowedMethods = ['map', 'prepend', 'watch', 'on', 'reset', 'filter'];
        const allowedUnits = ['done', 'fail', 'doneData', 'failData', 'pending', 'finally'];

        if (typeof prop === 'string' && allowedMethods.includes(prop)) {
           const method = (target as any)[prop];
           return typeof method === 'function' ? method.bind(target) : method;
        }
        if (typeof prop === 'string' && allowedUnits.includes(prop)) {
           return (target as any)[prop];
        }

        throw new RuntimePanic(
          `⛔ ZOMBIE STATE DETECTED: Attempted to access '${String(prop)}' on a unit from inactive region '${ctrl.name}'.`,
        );
      }
      
      const val = Reflect.get(target, prop, target);
      if (typeof val === 'function' && !is.unit(val)) return val.bind(target);
      return val;
    },
    apply(target, _thisArg, args) {
      if (!ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        throw new RuntimePanic(
          `⛔ ZOMBIE LOGIC DETECTED: Attempted to call a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.apply(target as Function, target, args);
    },
  });
}

export function resetMemoryState(desc: ModelDescriptor, memory: any[], baseOffset: number): void {
  unsafeZombieAccess(() => {
    for (const k in desc.props) {
      const f = desc.props[k];
      if (!f.isDep && f.kind === 'store') {
        const store = (memory[baseOffset + f.offset] as any)?.[RAW_UNIT] || memory[baseOffset + f.offset];
        if (is.store(store)) {
           (store as any).setState(f.initial);
        }
      }
    }
    for (const k in desc.features) {
      const f = desc.features[k];
      resetMemoryState(f.descriptor, memory, baseOffset + f.offset);
    }
    for (const g in desc.modes) {
      for (const c in desc.modes[g].cases) {
        const cm = desc.modes[g].cases[c];
        resetMemoryState(cm.descriptor, memory, baseOffset + cm.offset);
      }
    }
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
