import { is } from 'effector';
import type { ModelDescriptor } from './types';
import {
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  type LifecycleCtrl,
  type InstancesCache,
  type ManagersCache,
  getConstructionDepth,
  getAllowZombieAccess,
} from './lifecycle';

/**
 * PropDescriptor - Describes a property in the model.
 * Used to define getter/setter properties on the accessor prototype.
 */
export interface PropDescriptor {
  kind: string;
  offset: number;
  initial: any;
}

/**
 * FeatureDescriptor - Describes a feature in the model.
 * Used to define getter properties that create cached accessor instances.
 */
export interface FeatureDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * ModeCaseDescriptor - Describes a case within a mode group.
 */
export interface ModeCaseDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * ModeGroupDescriptor - Describes a mode group with its cases.
 */
export interface ModeGroupDescriptor {
  cases: Record<string, ModeCaseDescriptor>;
}

/**
 * ModeManagerDescriptor - Describes a mode group manager for accessor generation.
 */
export interface ModeManagerDescriptor {
  /** The name of the mode group */
  groupName: string;
  /** List of case names in this mode group */
  cases: string[];
}

/**
 * FeatureManagerDescriptor - Describes a feature manager for accessor generation.
 */
export interface FeatureManagerDescriptor {
  /** The feature key name */
  key: string;
  /** The type of feature definition */
  type: 'dynamic' | 'reactive' | 'static';
}

/**
 * GeneratedAccessor - The base class for model instance accessors.
 */
export class GeneratedAccessor {
  /** The lifecycle controller for this accessor's region */
  public ctrl: LifecycleCtrl;
  /** The shared memory array for the model instance */
  public memory: unknown[];
  /** The base offset in memory where this accessor's data starts */
  public baseOffset: number;

  /** @internal Cache for manager API objects */
  private _modesCache?: any;
  /** @internal Cache for feature manager API objects */
  private _featuresCache?: any;
  /** @internal Cache for the root managers object */
  private _managersCache?: any;

  constructor(memory: unknown[], baseOffset: number, ctrl?: LifecycleCtrl) {
    this.memory = memory;
    this.baseOffset = baseOffset;

    if (ctrl) {
      this.ctrl = ctrl;
    } else {
      const controllers = (memory as any)[CONTROLLERS];
      this.ctrl = controllers
        ? controllers.get(baseOffset)
        : {
            isActive: true,
            name: 'Legacy/Raw',
            activate: () => {},
            deactivate: () => {},
          };
    }
  }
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
        // Allow reading stores even from inactive regions to support cross-mode connections (e.g. combine)
        // But throw if it's not a store (e.g. attempting to trigger an event or call an effect)
        if (!is.store(val)) {
          throw new Error(
            `⛔ ZOMBIE ACCESS: Attempted to access non-store prop '${key}' from inactive region '${this.ctrl.name}'.`,
          );
        }
      }
      if (val === undefined && (descriptor.kind === 'store' || descriptor.kind === 'array')) {
        // console.warn(`[Apex] Accessing uninitialized prop '${key}' at offset ${this.baseOffset + descriptor.offset}`);
      }
      return val;
    },
    set:
      descriptor.kind === 'val'
        ? undefined
        : function (this: GeneratedAccessor, v: any) {
            if (
              checkZombie &&
              getConstructionDepth() === 0 &&
              !getAllowZombieAccess() &&
              !this.ctrl.isActive
            ) {
              throw new Error(
                `⛔ ZOMBIE WRITE: Attempted to write prop '${key}' to inactive region '${this.ctrl.name}'.`,
              );
            }
            this.memory[this.baseOffset + descriptor.offset] = v;
          },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines a feature property on the accessor prototype with zombie protection.
 */
export function defineFeature(
  prototype: any,
  key: string,
  descriptor: FeatureDescriptor,
  instancesSymbol: symbol,
): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const mem = this.memory as any;
      const abs = this.baseOffset + descriptor.offset;
      const controllers = mem[CONTROLLERS];
      const featCtrl = controllers?.get(abs);

      if (
        getConstructionDepth() === 0 &&
        !getAllowZombieAccess() &&
        featCtrl &&
        !featCtrl.isActive
      ) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access feature '${key}' from inactive region '${featCtrl.name}'.`,
        );
      }

      const cache = mem[instancesSymbol] as InstancesCache;

      let sub = cache.get(abs);
      if (!sub || !(sub instanceof Map)) {
        sub = new Map<any, any>();
        cache.set(abs, sub);
      }

      const klass = descriptor.descriptor.AccessorClass;
      if (sub.has(klass)) return sub.get(klass);

      const inst = new klass(this.memory, abs);
      sub.set(klass, inst);
      return inst;
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines a mode group property on the accessor prototype with zombie protection.
 */
export function defineModeGroup(
  prototype: any,
  groupName: string,
  modeDescriptor: ModeGroupDescriptor,
  instancesSymbol: symbol,
): void {
  Object.defineProperty(prototype, groupName, {
    get(this: GeneratedAccessor) {
      if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !this.ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access mode group '${groupName}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      const gObj: Record<string, GeneratedAccessor> = {};
      for (const caseName in modeDescriptor.cases) {
        const caseDesc = modeDescriptor.cases[caseName];
        Object.defineProperty(gObj, caseName, {
          get: () => {
            const mem = this.memory as any;
            const abs = this.baseOffset + caseDesc.offset;
            const controllers = mem[CONTROLLERS];
            const caseCtrl = controllers?.get(abs);

            if (
              getConstructionDepth() === 0 &&
              !getAllowZombieAccess() &&
              caseCtrl &&
              !caseCtrl.isActive
            ) {
              throw new Error(
                `⛔ ZOMBIE ACCESS: Attempted to access mode case '${groupName}.${caseName}' from inactive region '${caseCtrl.name}'.`,
              );
            }

            const cache = mem[instancesSymbol] as InstancesCache;

            let sub = cache.get(abs);
            if (!sub || !(sub instanceof Map)) {
              sub = new Map<any, any>();
              cache.set(abs, sub);
            }

            const klass = caseDesc.descriptor.AccessorClass;
            if (sub.has(klass)) return sub.get(klass);

            const inst = new klass(this.memory, abs);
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

/**
 * Creates a deep read-only proxy that prevents modification of nested objects.
 * Used for manager API objects to ensure they remain read-only from the accessor.
 */
function createReadOnlyProxy(target: any): any {
  if (!target || typeof target !== 'object' || is.unit(target)) return target;

  return new Proxy(target, {
    get(obj, prop) {
      const value = Reflect.get(obj, prop);
      if (value && typeof value === 'object' && !is.unit(value)) {
        return createReadOnlyProxy(value);
      }
      return value;
    },
    set(obj, prop) {
      throw new Error(`⛔ Manager API is read-only: Cannot set property '${String(prop)}'.`);
    },
    deleteProperty(obj, prop) {
      throw new Error(`⛔ Manager API is read-only: Cannot delete property '${String(prop)}'.`);
    },
  });
}

/**
 * Defines the root mode managers property on the accessor prototype.
 */
export function defineModeManagers(prototype: any, descriptors: ModeManagerDescriptor[]): void {
  Object.defineProperty(prototype, 'modes', {
    get(this: any) {
      if (this._modesCache) return this._modesCache;

      if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !this.ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access mode managers from inactive region '${this.ctrl.name}'.`,
        );
      }

      const managers = (this.memory as any)[MANAGERS] as ManagersCache;
      const managerApis = managers?.get(this.baseOffset);
      if (!managerApis || !managerApis.modes) return {};

      const result: any = {};
      const ctrl = this.ctrl;

      for (const modeDesc of descriptors) {
        const modeManager = managerApis.modes[modeDesc.groupName];
        if (!modeManager) continue;

        const groupMgr: any = {
          $current: modeManager.$current,
          $idle: modeManager.$idle,
        };

        for (const caseName of modeDesc.cases) {
          const caseManager = modeManager[caseName];
          if (!caseManager) continue;

          Object.defineProperty(groupMgr, caseName, {
            get: () => {
              if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !ctrl.isActive) {
                throw new Error(
                  `⛔ ZOMBIE ACCESS: Attempted to access mode case manager '${modeDesc.groupName}.${caseName}' from inactive region '${ctrl.name}'.`,
                );
              }
              return createReadOnlyProxy(caseManager);
            },
            enumerable: true,
            configurable: true,
          });
        }

        result[modeDesc.groupName] = groupMgr;
      }

      this._modesCache = createReadOnlyProxy(result);
      return this._modesCache;
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines the root feature managers property on the accessor prototype.
 */
export function defineFeatureManagers(
  prototype: any,
  descriptors: FeatureManagerDescriptor[],
): void {
  Object.defineProperty(prototype, 'features', {
    get(this: any) {
      if (this._featuresCache) return this._featuresCache;

      if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !this.ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access feature managers from inactive region '${this.ctrl.name}'.`,
        );
      }

      const managers = (this.memory as any)[MANAGERS] as ManagersCache;
      const managerApis = managers?.get(this.baseOffset);
      if (!managerApis || !managerApis.features) return {};

      const result: any = {};
      const ctrl = this.ctrl;

      for (const descriptor of descriptors) {
        const featureManager = managerApis.features[descriptor.key];

        if (descriptor.type === 'static') {
          result[descriptor.key] = null;
          continue;
        }

        if (!featureManager) {
          // If manager is not found yet, but we have a descriptor, it means it's dynamic but not initialized?
          // This can happen if walkLogic hasn't run yet, but it should have.
          continue;
        }

        Object.defineProperty(result, descriptor.key, {
          get: () => {
            if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !ctrl.isActive) {
              throw new Error(
                `⛔ ZOMBIE ACCESS: Attempted to access feature manager '${descriptor.key}' from inactive region '${this.ctrl.name}'.`,
              );
            }
            return createReadOnlyProxy(featureManager);
          },
          enumerable: true,
          configurable: true,
        });
      }

      this._featuresCache = createReadOnlyProxy(result);
      return this._featuresCache;
    },
    enumerable: true,
    configurable: true,
  });
}

/**
 * Defines the root managers accessor on the accessor prototype.
 */
export function defineManagersRoot(
  prototype: any,
  _modeDescriptors: ModeManagerDescriptor[],
  _featureDescriptors: FeatureManagerDescriptor[],
): void {
  Object.defineProperty(prototype, 'managers', {
    get(this: any) {
      if (this._managersCache) return this._managersCache;

      if (getConstructionDepth() === 0 && !getAllowZombieAccess() && !this.ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access managers from inactive region '${this.ctrl.name}'.`,
        );
      }

      const self = this;
      this._managersCache = createReadOnlyProxy({
        get modes() {
          return self.modes;
        },
        get features() {
          return self.features;
        },
      });
      return this._managersCache;
    },
    enumerable: true,
    configurable: true,
  });
}
