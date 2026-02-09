import { is, sample, createStore, createEvent, createEffect, attach } from 'effector';
import type { ModelDescriptor, UnionDefinition, GroupDefinition } from './types';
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
            self.ctrl.verifyDependenciesActive(self.ctrl.implContext?.deps || {});
          }
          return Reflect.apply(target, target, args);
        },
      }),
      disable: self.ctrl.disable,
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
      this.ctrl.verifyDependenciesActive(this.ctrl.implContext?.deps || {});
    }
    this.ctrl.enable();
  }

  /**
   * .disable() - Deactivate the model.
   */
  disable(): void {
    this.ctrl.disable();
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

      let rawUnit: any = (unit as any)[RAW_UNIT] || unit;
      if ((rawUnit as any)[RAW_UNIT]) rawUnit = (rawUnit as any)[RAW_UNIT];

      if (is.effect(rawUnit)) {
        // For effects, we use attach() to transform input params
        // This properly wraps the effect while preserving fork scope handlers
        const wrapper = attach({
          effect: rawUnit,
          mapParams: (params: any) => {
            if (params === UNREACHABLE) return UNREACHABLE;
            return transformFn(params);
          },
        });
        projected[key] = wrapper;
      } else if (is.store(rawUnit)) {
        projected[key] = rawUnit.map((v: any) => {
          if (v === UNREACHABLE) return UNREACHABLE;
          return transformFn(v);
        });
      } else if (is.event(rawUnit)) {
        if (is.targetable(unit)) {
          const input = (rawUnit as any).prepend((p: any) => {
            if (p === UNREACHABLE) return UNREACHABLE;
            return transformFn(p);
          });
          const output = (rawUnit as any).map((v: any) => {
            if (v === UNREACHABLE) return UNREACHABLE;
            return transformFn(v);
          });
          projected[key] = input;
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

    const internalKeys = [
      '__',
      'api',
      'ctrl',
      'memory',
      'baseOffset',
      'map',
      'enable',
      'disable',
    ];

    let current = this;
    while (current && current !== Object.prototype) {
      for (const propKey of Object.getOwnPropertyNames(current)) {
        if (!(propKey in projected) && !internalKeys.includes(propKey)) {
          // @ts-ignore
          const val = this[propKey];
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
      const val = this.memory[this.baseOffset + descriptor.offset];

      if (
        checkZombie &&
        getConstructionDepth() === 0 &&
        !getAllowZombieAccess() &&
        !this.ctrl.isActive
      ) {
        throw new RuntimePanic(
          `⛔ ZOMBIE ACCESS: Attempted to access prop '${key}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      return val;
    },
    set(this: GeneratedAccessor, v: any) {
      if (getConstructionDepth() === 0) {
        const isWritable = descriptor.kind !== 'val' && descriptor.direction === 'bi';
        if (!isWritable) {
          throw new Error(`Property '${key}' is read-only.`);
        }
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
 * Helper to get or create model instance at specific memory location.
 */
function getOrCreateInstance(accessor: GeneratedAccessor, abs: number, descriptor: any): any {
  const cache = (accessor.memory as any)[INSTANCES] as InstancesCache;
  let sub = cache.get(abs);
  if (!sub || !(sub instanceof Map)) {
    sub = new Map<any, any>();
    cache.set(abs, sub);
  }
  const klass = descriptor.AccessorClass;
  if (sub.has(klass)) return sub.get(klass);

  const existing = accessor.memory[abs];
  if (existing instanceof klass) {
    sub.set(klass, existing);
    return existing;
  }

  const controllers = (accessor.memory as any)[CONTROLLERS];
  const ctrl = controllers?.get(abs);
  const inst = new klass(accessor.memory, abs, ctrl);
  sub.set(klass, inst);
  return inst;
}

/**
 * Defines a model property (Static Feature) on the accessor prototype.
 */
export function defineModel(prototype: any, key: string, descriptor: any): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      return getOrCreateInstance(
        this,
        this.baseOffset + descriptor.offset,
        descriptor.model.$descriptor,
      );
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines a union property on the accessor prototype.
 */
export function defineUnion(prototype: any, key: string, descriptor: any): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const gObj: any = {};
      const self = this;

      Object.defineProperty(gObj, '__', {
        get: () => {
          const managers = (self.memory as any)[MANAGERS] as ManagersCache;
          const managerApis = managers?.get(self.baseOffset);
          const manager = managerApis?.modes?.[key];
          // Fallback must include $active for consistency when manager not yet cached
          return manager || { $current: createStore(null), set: createEvent(), $active: createStore(false) };
        },
        enumerable: false,
        configurable: true,
      });

      for (const vKey in descriptor.variants) {
        const variant = descriptor.variants[vKey];
        Object.defineProperty(gObj, vKey, {
          get: () => {
            const inst = getOrCreateInstance(
              self,
              self.baseOffset + variant.offset,
              variant.descriptor,
            );

            // SingleModeLifecycle under __
            if (!(inst as any)._vLifecycleCache) {
              const controllers = (self.memory as any)[CONTROLLERS];
              const ctrl = controllers.get(self.baseOffset + variant.offset) as LifecycleCtrl;
              (inst as any)._vLifecycleCache = {
                $active: ctrl.isActiveStore,
                enable: ctrl.enable,
              };
              Object.defineProperty(inst, '__', {
                get: () => (inst as any)._vLifecycleCache,
                configurable: true,
              });
            }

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

/**
 * Defines a group property on the accessor prototype.
 */
export function defineGroup(prototype: any, key: string, descriptor: any): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const gObj: any = {};
      const self = this;

      Object.defineProperty(gObj, '__', {
        get: () => {
          const managers = (self.memory as any)[MANAGERS] as ManagersCache;
          const managerApis = managers?.get(self.baseOffset);
          const manager = managerApis?.features?.[key];
          // Fallback must include $active for consistency when manager not yet cached
          return (
            manager || {
              $current: createStore(new Set()),
              enable: createEvent(),
              disable: createEvent(),
              all: createEvent(),
              $active: createStore(false),
            }
          );
        },
        enumerable: false,
        configurable: true,
      });

      for (const mKey in descriptor.members) {
        const member = descriptor.members[mKey];
        Object.defineProperty(gObj, mKey, {
          get: () => {
            const inst = getOrCreateInstance(
              self,
              self.baseOffset + member.offset,
              member.descriptor,
            );

            // InstanceLifecycle under __
            if (!(inst as any)._gLifecycleCache) {
              const controllers = (self.memory as any)[CONTROLLERS];
              const ctrl = controllers.get(self.baseOffset + member.offset) as LifecycleCtrl;
              (inst as any)._gLifecycleCache = {
                $active: ctrl.isActiveStore,
                enable: ctrl.enable,
                disable: ctrl.disable,
              };
              Object.defineProperty(inst, '__', {
                get: () => (inst as any)._gLifecycleCache,
                configurable: true,
              });
            }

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

export function defineManagersRoot(
  prototype: any,
  _modeDescriptors: any[],
  _featureDescriptors: any[],
): void {
  Object.defineProperty(prototype, 'managers', {
    get(this: any) {
      const managers = (this.memory as any)[MANAGERS] as ManagersCache;
      return managers?.get(this.baseOffset) || { api: {} };
    },
    enumerable: false,
    configurable: true,
  });
}
