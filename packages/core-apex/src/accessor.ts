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
  guardAction,
  guardEffect,
  guardStore,
  guardEvent,
  type UnreachableStore,
} from './lifecycle';

/**
 * createAccessorFactory - Creates a factory for generating guarded units.
 */
export function createAccessorFactory(ctrl: LifecycleCtrl) {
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
  ctrl: LifecycleCtrl,
  propName: string,
  kind: string,
): Unit<any> {
  const unit = mem[offset];
  switch (kind) {
    case 'action':
      return guardAction(unit as EventCallable<any>, ctrl, propName);
    case 'effect':
      return guardEffect(unit as Effect<any, any, any>, ctrl, propName);
    case 'event':
      return guardEvent(unit as EventCallable<any>, ctrl, propName);
    case 'store':
      return guardStore(unit as Store<any>, ctrl, propName);
    default:
      return unit;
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
      enable: new Proxy(self.ctrl.enable, {
        apply(target, thisArg, args) {
          if (!self.ctrl.isActive) {
            self.ctrl.verifyDependenciesActive(self.ctrl.setupContext?.deps || {});
          }
          return Reflect.apply(target, target, args);
        },
      }),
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
    if (!this.ctrl.isActive) {
      this.ctrl.verifyDependenciesActive(this.ctrl.setupContext?.deps || {});
    }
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
      // @ts-ignore
      const unit = this[key];
      if (!unit) continue;

      // Unwrap units: instance[key] returns a safeUnit proxy.
      // proxy[RAW_UNIT] returns the guardedStore (combine result) or rawStore.
      // guardedStore[RAW_UNIT] returns the rawStore.
      let rawUnit = (unit as any)[RAW_UNIT] || unit;
      if ((rawUnit as any)[RAW_UNIT]) rawUnit = (rawUnit as any)[RAW_UNIT];

      if (is.effect(rawUnit)) {
        const wrapper = createEffect((params: any) => rawUnit(transformFn(params)));
        projected[key] = wrapper;
      } else if (is.store(rawUnit)) {
        projected[key] = rawUnit.map((v: any) => {
          if (v === UNREACHABLE) return UNREACHABLE;
          return transformFn(v);
        });
      } else if (is.event(rawUnit)) {
        // v2.0 transformation logic:
        // Output mapping (Events/Stores) uses .map()
        // Input mapping (Actions/Effects) uses .prepend()

        if (is.targetable(unit)) {
          // v2.0 bidirectional mapping:
          // Input mapping uses .prepend(), Output mapping uses .map()
          const input = rawUnit.prepend((p: any) => {
            if (p === UNREACHABLE) return UNREACHABLE;
            return transformFn(p);
          });
          const output = rawUnit.map((v: any) => {
            if (v === UNREACHABLE) return UNREACHABLE;
            return transformFn(v);
          });

          // v2.0: For targetable units (Actions/Effects), we prioritize INPUT mapping.
          projected[key] = input;
        } else {
          // Plain event (OUTPUT): Map the output signal
          projected[key] = rawUnit.map((v: any) => {
            if (v === UNREACHABLE) return UNREACHABLE;
            return transformFn(v);
          });
        }
      } else {
        projected[key] = transformFn(unit);
      }
    }

    // Copy all other properties from the original instance
    const internalKeys = [
      '__',
      'api',
      'ctrl',
      'memory',
      'baseOffset',
      'map',
      'enable',
      'disable',
      'toggle',
    ];

    // Use Object.getOwnPropertyNames to get all properties including getters from the prototype chain
    let current = this;
    while (current && current !== Object.prototype) {
      for (const propKey of Object.getOwnPropertyNames(current)) {
        if (!(propKey in projected) && !internalKeys.includes(propKey)) {
          // @ts-ignore
          const val = this[propKey];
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
                  throw new RuntimePanic(
                    `⛔ ZOMBIE ACCESS: Attempted to invoke adapter property '${String(prop)}' when original model is disabled.`,
                  );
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

export interface PropDescriptor {
  kind: string;
  offset: number;
  initial: any;
  direction?: string;
}
export interface FeatureDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}
export interface ModeCaseDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}
export interface ModeGroupDescriptor {
  cases: Record<string, ModeCaseDescriptor>;
}
export interface ModeManagerDescriptor {
  groupName: string;
  cases: string[];
}
export interface FeatureManagerDescriptor {
  key: string;
  type: 'dynamic' | 'reactive' | 'static';
}

/**
 * Defines a property on the accessor prototype with zombie protection.
 */
export function defineProp(
  prototype: any,
  key: string,
  descriptor: PropDescriptor,
  checkZombie: boolean = true,
): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      // Get the value first to check if it's a unit
      const val = this.memory[this.baseOffset + descriptor.offset];

      if (
        checkZombie &&
        getConstructionDepth() === 0 &&
        !getAllowZombieAccess() &&
        !this.ctrl.isActive &&
        !is.unit(val)
      ) {
        throw new RuntimePanic(
          `⛔ ZOMBIE ACCESS: Attempted to access prop '${key}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      return val;
    },
    set(this: GeneratedAccessor, v: any) {
      if (getConstructionDepth() === 0) {
        // Read-only check: NEVER bypassed by unsafeZombieAccess
        const isWritable = descriptor.kind !== 'val' && descriptor.direction === 'bi';
        if (!isWritable) {
          throw new Error(`Property '${key}' is read-only.`);
        }
        // Zombie check: Bypassed by unsafeZombieAccess or if active
        if (!this.ctrl.isActive && !getAllowZombieAccess()) {
          throw new RuntimePanic(
            `⛔ ZOMBIE WRITE: Attempted to write prop '${key}' to inactive region '${this.ctrl.name}'.`,
          );
        }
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
export function defineFeature(
  prototype: any,
  key: string,
  descriptor: FeatureDescriptor,
  instancesSymbol: symbol,
): void {
  Object.defineProperty(prototype, key, {
    set(this: GeneratedAccessor, v: any) {
      this.memory[this.baseOffset + descriptor.offset] = v;
    },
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

      // Check if instance already exists in memory (from factory)
      const existing = this.memory[abs];
      if (existing instanceof klass) {
        sub.set(klass, existing);
        return existing;
      }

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
export function defineModeGroup(
  prototype: any,
  groupName: string,
  modeDescriptor: ModeGroupDescriptor,
  instancesSymbol: symbol,
): void {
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

          if (!modeManager) {
            // Fallback for modes that haven't been initialized (e.g. nested modes of inactive case)
            // or if managers cache is somehow missing this group.
            return {
              $current: createStore(null),
              changed: createEvent(),
              setMode: createEvent(),
            };
          }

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

            // Check if instance already exists in memory (from factory)
            const existing = self.memory[abs];
            if (existing instanceof klass) {
              sub.set(klass, existing);
              return existing;
            }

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

export function defineModeManagers(prototype: any, descriptors: ModeManagerDescriptor[]): void {}

export function defineFeatureManagers(
  prototype: any,
  descriptors: FeatureManagerDescriptor[],
): void {}

export function defineManagersRoot(
  prototype: any,
  _modeDescriptors: ModeManagerDescriptor[],
  _featureDescriptors: FeatureManagerDescriptor[],
): void {
  Object.defineProperty(prototype, 'managers', {
    get(this: any) {
      const managers = (this.memory as any)[MANAGERS] as ManagersCache;
      return managers?.get(this.baseOffset) || { modes: {}, features: {} };
    },
    enumerable: false,
    configurable: true,
  });
}
