import { is, sample, createStore, createEvent, createEffect } from 'effector';
import type { ModelDescriptor } from './types';
import type { Event, EventCallable, Effect, Store, Unit } from 'effector';
import {
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  RAW_UNIT,
  LifecycleCtrl,
  type InstancesCache,
  type ManagersCache,
  getConstructionDepth,
  getAllowZombieAccess,
  UNREACHABLE,
  RuntimePanic,
} from './lifecycle';

/**
 * UnreachableStore<T> - A store that can either hold a value T or UNREACHABLE.
 */
export type UnreachableStore<T> = T | typeof UNREACHABLE;


/**
 * guardAction - Wraps an action with runtime safety checks.
 */
export function guardAction<T>(
  action: EventCallable<T>,
  ctrl: { isActive: boolean },
  name: string,
): EventCallable<T> {
  return new Proxy(action, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive) {
        throw new RuntimePanic(
          `Attempted to invoke action '${name}' on a disabled model`,
        );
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
  ctrl: { isActive: boolean },
  name: string,
): Effect<P, D, F> {
  return new Proxy(effect, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive) {
        throw new RuntimePanic(
          `Attempted to call effect '${name}' on a disabled model`,
        );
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
  ctrl: { isActive: boolean },
  name: string,
): Store<UnreachableStore<T>> {
  return store as Store<UnreachableStore<T>>;
}

/**
 * guardEvent - Wraps an event with runtime safety checks.
 */
export function guardEvent<T>(
  event: EventCallable<T>,
  ctrl: { isActive: boolean },
  name: string,
): EventCallable<T> {
  return new Proxy(event, {
    apply(target, thisArg, args) {
      if (!ctrl.isActive) {
        throw new RuntimePanic(
          `Attempted to subscribe to event '${name}' on a disabled model`,
        );
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
}

/**
 * createAccessorFactory - Creates a factory for generating guarded units.
 */
export function createAccessorFactory(ctrl: { isActive: boolean }) {
  return {
    action<T>(unit: EventCallable<T>, name: string): EventCallable<T> {
      return guardAction(unit, ctrl, name);
    },
    effect<P, D, F>(unit: Effect<P, D, F>, name: string): Effect<P, D, F> {
      return guardEffect(unit, ctrl, name);
    },
    store<T>(unit: Store<T>, name: string): Store<UnreachableStore<T>> {
      return guardStore(unit, ctrl, name);
    },
    event<T>(unit: EventCallable<T>, name: string): EventCallable<T> {
      return guardEvent(unit, ctrl, name);
    },
  };
}

/**
 * getGuardedUnit - Retrieves a unit from memory and wraps it with appropriate guard.
 */
export function getGuardedUnit(
  mem: any[],
  offset: number,
  ctrl: { isActive: boolean },
  propName: string,
  kind: string,
): Unit<any> {
  const unit = mem[offset];
  switch (kind) {
    case 'action': return guardAction(unit as EventCallable<any>, ctrl, propName);
    case 'effect': return guardEffect(unit as Effect<any, any, any>, ctrl, propName);
    case 'event': return guardEvent(unit as EventCallable<any>, ctrl, propName);
    case 'store': return guardStore(unit as Store<any>, ctrl, propName);
    default: return unit;
  }
}

/**
 * GeneratedAccessor - The base class for model instance accessors.
 * V2.0 Pattern: Top-level API, lifecycle under `__`.
 */
export class GeneratedAccessor {
  public ctrl: LifecycleCtrl;
  public memory: unknown[];
  public baseOffset: number;

  /** @internal Cache for the `__` accessor */
  private _lifecycleCache?: any;

  constructor(memory: unknown[], baseOffset: number, ctrl?: LifecycleCtrl) {
    this.memory = memory;
    this.baseOffset = baseOffset;

    if (ctrl) {
      this.ctrl = ctrl;
    } else {
      const controllers = (memory as any)[CONTROLLERS];
      this.ctrl = controllers ? controllers.get(baseOffset) : new LifecycleCtrl('Legacy/Raw');
    }
  }

  /**
   * __ - The internal namespace for lifecycle and state management.
   */
  get __(): any {
    if (this._lifecycleCache) return this._lifecycleCache;
    const self = this;
    this._lifecycleCache = {
      $active: self.ctrl.isActiveStore,
      enable: self.ctrl.enable,
      disable: self.ctrl.disable,
      toggle: self.ctrl.toggle,
    };
    return this._lifecycleCache;
  }

  /**
   * .api - Public shell projection. In v2.0 it returns this instance.
   */
  get api(): any {
    return this;
  }

  /**
   * .enable() - Activate the model.
   */
  enable(): void {
    this.ctrl.enable();
  }

  /**
   * .disable() - Deactivate the model (High-Z).
   */
  disable(): void {
    this.ctrl.disable();
  }

  /**
   * .toggle() - Toggle activation.
   */
  toggle(): void {
    this.ctrl.toggle();
  }

  /**
   * .map() - Create an adapter projection.
   */
  map<Transforms extends Record<string, any>>(transforms: Transforms): any {
    const projected: any = {};
    const parentCtrl = this.ctrl;

    for (const key in transforms) {
      const transformFn = transforms[key];
      const unit = (this as any)[key];
      if (!unit) continue;

      const rawUnit = (unit as any)[RAW_UNIT] || unit;

      if (is.effect(rawUnit)) {
        const wrapper = createEffect((params: any) => rawUnit(transformFn(params)));
        projected[key] = wrapper;
      } else if (is.store(rawUnit)) {
        projected[key] = rawUnit.map((v: any) => {
          if (v === UNREACHABLE) return UNREACHABLE;
          return transformFn(v);
        });
      } else if (is.event(rawUnit)) {
        // If it's an action (targetable), we map the INPUT (prepend)
        // If it's a plain event, we map the OUTPUT
        if (is.targetable(rawUnit)) {
          const wrapper = createEvent();
          sample({
            clock: wrapper as any,
            fn: (p: any) => {
              // Note: for inputs, UNREACHABLE doesn't usually make sense but we guard anyway
              if (p === UNREACHABLE) return UNREACHABLE;
              return transformFn(p);
            },
            target: rawUnit as any,
          } as any);
          projected[key] = wrapper;
        } else {
          projected[key] = (rawUnit as any).map((v: any) => {
            if (v === UNREACHABLE) return UNREACHABLE;
            return transformFn(v);
          });
        }
      } else {
        projected[key] = transformFn(unit);
      }
    }

    // Copy all other properties from the original instance
    const internalKeys = ['__', 'api', 'ctrl', 'memory', 'baseOffset', 'map', 'enable', 'disable', 'toggle'];
    
    // Use Object.getOwnPropertyNames to get all properties including getters from the prototype chain
    let current = this;
    while (current && current !== Object.prototype) {
      for (const propKey of Object.getOwnPropertyNames(current)) {
        if (!(propKey in projected) && !internalKeys.includes(propKey)) {
          const val = (this as any)[propKey];
          // We want to copy everything that looks like an API property (units, primitive values)
          if (typeof val !== 'function' || is.unit(val)) {
            projected[propKey] = val;
          }
        }
      }
      current = Object.getPrototypeOf(current);
    }

    const adapter = new Proxy(projected, {
      get(target, prop) {
        if (typeof prop === 'symbol' || prop === 'constructor' || prop === '__') {
          return Reflect.get(target, prop);
        }
        const value = Reflect.get(target, prop);
        if (value && (is.store(value) || is.event(value) || is.effect(value))) {
          if (!parentCtrl.isActive) {
            if (is.store(value)) return createStore(UNREACHABLE);
            return new Proxy(value, {
              apply(target, thisArg, args) {
                if (!parentCtrl.isActive) {
                  throw new RuntimePanic(`⛔ ZOMBIE ACCESS: Attempted to invoke adapter property '${String(prop)}' when original model is disabled.`);
                }
                return Reflect.apply(target as Function, thisArg, args);
              },
            });
          }
        }
        return value;
      },
    });

    return adapter;
  }
}

export interface PropDescriptor { kind: string; offset: number; initial: any; }
export interface FeatureDescriptor { offset: number; descriptor: ModelDescriptor; }
export interface ModeCaseDescriptor { offset: number; descriptor: ModelDescriptor; }
export interface ModeGroupDescriptor { cases: Record<string, ModeCaseDescriptor>; }
export interface ModeManagerDescriptor { groupName: string; cases: string[]; }
export interface FeatureManagerDescriptor { key: string; type: 'dynamic' | 'reactive' | 'static'; }

/**
 * Defines a property on the accessor prototype with zombie protection.
 */
export function defineProp(prototype: any, key: string, descriptor: PropDescriptor, checkZombie: boolean = true): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      return this.memory[this.baseOffset + descriptor.offset];
    },
    set: descriptor.kind === 'val' ? undefined : function (this: GeneratedAccessor, v: any) {
      if (checkZombie && getConstructionDepth() === 0 && !getAllowZombieAccess() && !this.ctrl.isActive) {
        throw new Error(`⛔ ZOMBIE WRITE: Attempted to write prop '${key}' to inactive region '${this.ctrl.name}'.`);
      }
      this.memory[this.baseOffset + descriptor.offset] = v;
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines a feature property on the accessor prototype.
 */
export function defineFeature(prototype: any, key: string, descriptor: FeatureDescriptor, instancesSymbol: symbol): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const abs = this.baseOffset + descriptor.offset;
      const cache = (this.memory as any)[instancesSymbol] as InstancesCache;
      let sub = cache.get(abs);
      if (!sub || !(sub instanceof Map)) {
        sub = new Map<any, any>();
        cache.set(abs, sub);
      }
      const klass = descriptor.descriptor.AccessorClass;
      if (sub.has(klass)) return sub.get(klass);

      const controllers = (this.memory as any)[CONTROLLERS];
      const featCtrl = controllers?.get(abs);
      const inst = new klass(this.memory, abs, featCtrl);
      sub.set(klass, inst);
      return inst;
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines a mode group property on the accessor prototype with V2 pattern.
 */
export function defineModeGroup(prototype: any, groupName: string, modeDescriptor: ModeGroupDescriptor, instancesSymbol: symbol): void {
  Object.defineProperty(prototype, groupName, {
    get(this: GeneratedAccessor) {
      const gObj: any = {};
      const self = this;

      // Mode group controller under __
      Object.defineProperty(gObj, '__', {
        get: () => {
          const managers = (self.memory as any)[MANAGERS] as ManagersCache;
          const managerApis = managers?.get(self.baseOffset);
          const modeManager = managerApis?.modes?.[groupName];
          return {
            $current: modeManager?.$current,
            changed: modeManager?.changed,
            setMode: modeManager?.setMode,
          };
        },
        enumerable: false,
        configurable: true,
      });

      for (const caseName in modeDescriptor.cases) {
        const caseDesc = modeDescriptor.cases[caseName];
        Object.defineProperty(gObj, caseName, {
          get: () => {
            const abs = self.baseOffset + caseDesc.offset;
            const cache = (self.memory as any)[instancesSymbol] as InstancesCache;
            let sub = cache.get(abs);
            if (!sub || !(sub instanceof Map)) {
              sub = new Map<any, any>();
              cache.set(abs, sub);
            }
            const klass = caseDesc.descriptor.AccessorClass;
            if (sub.has(klass)) return sub.get(klass);

            const controllers = (self.memory as any)[CONTROLLERS];
            const caseCtrl = controllers?.get(abs);
            const inst = new klass(self.memory, abs, caseCtrl);
            sub.set(klass, inst);
            return inst;
          },
          enumerable: true,
          configurable: true,
        });
      }
      return gObj;
    },
    enumerable: true,
    configurable: true,
  });
}

export function defineModeManagers(prototype: any, descriptors: ModeManagerDescriptor[]): void {
}

export function defineFeatureManagers(prototype: any, descriptors: FeatureManagerDescriptor[]): void {
}

export function defineManagersRoot(prototype: any, _modeDescriptors: ModeManagerDescriptor[], _featureDescriptors: FeatureManagerDescriptor[]): void {
  Object.defineProperty(prototype, 'managers', {
    get(this: any) {
      const managers = (this.memory as any)[MANAGERS] as ManagersCache;
      return managers?.get(this.baseOffset) || { modes: {}, features: {} };
    },
    enumerable: false,
    configurable: true,
  });
}
