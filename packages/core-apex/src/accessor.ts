import type {
  ModelDescriptor,
} from './types';
import {
  INSTANCES,
  CONTROLLERS,
  type LifecycleCtrl,
  type InstancesCache,
} from './lifecycle';
import {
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
 * GeneratedAccessor - The base class for model instance accessors.
 *
 * This class provides property access to model state through a memory array
 * and base offset. Properties (props, features, modes) are defined on the
 * prototype during descriptor analysis.
 *
 * The accessor integrates zombie protection - if a region is inactive,
 * accessing its units will throw an error unless using unsafeZombieAccess().
 */
export class GeneratedAccessor {
  /** The lifecycle controller for this accessor's region */
  public ctrl: LifecycleCtrl;
  /** The shared memory array for the model instance */
  public memory: unknown[];
  /** The base offset in memory where this accessor's data starts */
  public baseOffset: number;

  /**
   * Creates a new GeneratedAccessor instance.
   *
   * @param memory - The shared memory array for the model instance
   * @param baseOffset - The base offset in memory where this accessor's data starts
   */
  constructor(
    memory: unknown[],
    baseOffset: number,
    ctrl?: LifecycleCtrl,
  ) {
    this.memory = memory;
    this.baseOffset = baseOffset;

    // If controller is provided, use it; otherwise retrieve from memory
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
 *
 * @param prototype - The prototype to define the property on
 * @param key - The property name
 * @param descriptor - The property descriptor
 * @param checkZombie - Whether to check zombie state (default: true)
 */
export function defineProp(
  prototype: any,
  key: string,
  descriptor: PropDescriptor,
  checkZombie: boolean = true,
): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const constructionDepth = getConstructionDepth();
      const allowZombieAccess = getAllowZombieAccess();

      if (
        checkZombie &&
        constructionDepth === 0 &&
        !allowZombieAccess &&
        !this.ctrl.isActive
      ) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to read prop '${key}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      const val = this.memory[this.baseOffset + descriptor.offset];
      if (val === undefined && (descriptor.kind === 'store' || descriptor.kind === 'array')) {
        console.warn(
          `[Apex] Accessing uninitialized prop '${key}' at offset ${this.baseOffset + descriptor.offset}`,
        );
      }
      return val;
    },
    set:
      descriptor.kind === 'val'
        ? undefined
        : function (this: GeneratedAccessor, v: any) {
            const constructionDepth = getConstructionDepth();
            const allowZombieAccess = getAllowZombieAccess();

            if (
              checkZombie &&
              constructionDepth === 0 &&
              !allowZombieAccess &&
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
 *
 * @param prototype - The prototype to define the property on
 * @param key - The feature name
 * @param descriptor - The feature descriptor
 * @param instancesSymbol - The symbol for the instances cache in memory
 */
export function defineFeature(
  prototype: any,
  key: string,
  descriptor: FeatureDescriptor,
  instancesSymbol: symbol,
): void {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const constructionDepth = getConstructionDepth();
      const allowZombieAccess = getAllowZombieAccess();

      if (
        constructionDepth === 0 &&
        !allowZombieAccess &&
        !this.ctrl.isActive
      ) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access feature '${key}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      const mem = this.memory as any;
      const cache = mem[instancesSymbol] as InstancesCache;
      const abs = this.baseOffset + descriptor.offset;

      // Use nested Map structure for cache to avoid key collisions in recursive structures
      // where different models might share the same base offset.
      // Cache structure: Map<Offset, Map<AccessorClass, Instance>>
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
 *
 * @param prototype - The prototype to define the property on
 * @param groupName - The mode group name
 * @param modeDescriptor - The mode group descriptor
 * @param instancesSymbol - The symbol for the instances cache in memory
 */
export function defineModeGroup(
  prototype: any,
  groupName: string,
  modeDescriptor: ModeGroupDescriptor,
  instancesSymbol: symbol,
): void {
  Object.defineProperty(prototype, groupName, {
    get(this: GeneratedAccessor) {
      const constructionDepth = getConstructionDepth();
      const allowZombieAccess = getAllowZombieAccess();

      if (
        constructionDepth === 0 &&
        !allowZombieAccess &&
        !this.ctrl.isActive
      ) {
        throw new Error(
          `⛔ ZOMBIE ACCESS: Attempted to access mode group '${groupName}' from inactive region '${this.ctrl.name}'.`,
        );
      }
      const gObj: Record<string, GeneratedAccessor> = {};
      for (const caseName in modeDescriptor.cases) {
        const caseDesc = modeDescriptor.cases[caseName];
        Object.defineProperty(gObj, caseName, {
          get: () => {
            const caseConstructionDepth = getConstructionDepth();
            const caseAllowZombieAccess = getAllowZombieAccess();

            if (
              caseConstructionDepth === 0 &&
              !caseAllowZombieAccess &&
              !this.ctrl.isActive
            ) {
              throw new Error(
                `⛔ ZOMBIE ACCESS: Attempted to access mode case '${groupName}.${caseName}' from inactive region '${this.ctrl.name}'.`,
              );
            }
            const mem = this.memory as any;
            const cache = mem[instancesSymbol] as InstancesCache;
            const abs = this.baseOffset + caseDesc.offset;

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
