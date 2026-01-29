import { is, type StoreWritable, type EventCallable, type Node } from 'effector';
import type { ModelDescriptor } from './types';

// ============================================================================
// 1. SYMBOL CONSTANTS
// ============================================================================

export const INSTANCES = Symbol.for('effector-model.instances');
export const CONTROLLERS = Symbol.for('apex.controllers');
export const MANAGERS = Symbol.for('apex.managers');
export const RAW_UNIT = Symbol.for('apex.rawUnit');

export type InstancesCache = Map<number, Map<any, any>>;

/**
 * ManagerAPIs - The structure of manager APIs stored in memory.
 * Contains mode group managers and feature managers for each memory offset.
 */
export type ManagerAPIs = {
  modes: Record<string, any>;
  features: Record<string, any>;
};

/**
 * ManagersCache - Cache storing manager APIs keyed by memory offset.
 * Maps base offsets to their respective manager API objects.
 */
export type ManagersCache = Map<number, ManagerAPIs>;

// ============================================================================
// 2. LIFECYCLE STATE VARIABLES
// ============================================================================

let CONSTRUCTION_DEPTH = 0;
let ALLOW_ZOMBIE_ACCESS = false;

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
// 4. LIFECYCLE CONTROLLER INTERFACE AND FACTORY
// ============================================================================

export interface LifecycleCtrl {
  isActive: boolean;
  name: string;
  activate: () => void;
  deactivate: () => void;
}

export function createLifecycleCtrl(
  name: string,
  initial: boolean,
): LifecycleCtrl {
  return {
    isActive: initial,
    name,
    activate() {
      this.isActive = true;
    },
    deactivate() {
      this.isActive = false;
    },
  };
}

// ============================================================================
// 5. SAFE UNIT (PROXY-BASED ZOMBIE PROTECTION)
// ============================================================================

export function safeUnit<T extends object>(unit: T, ctrl: LifecycleCtrl): T {
  return new Proxy(unit, {
    get(target, prop, receiver) {
      if (prop === RAW_UNIT) return target;
      // Allow system properties to bypass zombie check (required for runtime graph maintenance)
      if (
        typeof prop === 'symbol' ||
        prop === 'kind' ||
        prop === 'graph' ||
        prop === 'shortName' ||
        prop === 'sid' ||
        prop === 'defaultState'
      ) {
        return Reflect.get(target, prop, receiver);
      }
      if (CONSTRUCTION_DEPTH === 0 && !ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        // Allow Effector to access its own properties for graph maintenance even when inactive
        // This includes 'graphite', 'state', 'updates', etc.
        const stringProp = String(prop);
        if (
          stringProp === 'graphite' ||
          stringProp === 'state' ||
          stringProp === 'updates' ||
          stringProp === 'subscription' ||
          stringProp === 'family' ||
          stringProp === 'store'
        ) {
          return Reflect.get(target, prop, receiver);
        }

        throw new Error(
          `⛔ ZOMBIE STATE DETECTED: Attempted to access '${String(prop)}' on a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.get(target, prop, receiver);
    },
    apply(target, thisArg, args) {
      if (!ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE LOGIC DETECTED: Attempted to call a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.apply(target as Function, thisArg, args);
    },
  });
}

// ============================================================================
// 6. MEMORY STATE MANAGEMENT
// ============================================================================

export function resetMemoryState(
  desc: ModelDescriptor,
  memory: any[],
  baseOffset: number,
): void {
  for (const k in desc.props) {
    const f = desc.props[k];
    if (!f.isDep && (f.kind === 'store' || f.kind === 'array')) {
      const store = memory[baseOffset + f.offset];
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
}

export function attachReset(
  desc: ModelDescriptor,
  memory: any[],
  baseOffset: number,
  trigger: EventCallable<any>,
): void {
  for (const k in desc.props) {
    const f = desc.props[k];
    if (!f.isDep && (f.kind === 'store' || f.kind === 'array')) {
      const store = memory[baseOffset + f.offset];
      const rawStore = (store as any)[RAW_UNIT] || store;
      if (is.store(rawStore)) {
        (rawStore as StoreWritable<any>).reset(trigger);
      }
    }
  }
  for (const k in desc.features) {
    const f = desc.features[k];
    attachReset(f.descriptor, memory, baseOffset + f.offset, trigger);
  }
  for (const g in desc.modes) {
    for (const c in desc.modes[g].cases) {
      const cm = desc.modes[g].cases[c];
      attachReset(cm.descriptor, memory, baseOffset + cm.offset, trigger);
    }
  }
}

/**
 * Purges accessor instances from the cache for a specific memory range.
 * Used during mode switching to prevent memory fragmentation and leaks.
 *
 * @param memory - The shared memory array
 * @param instancesSymbol - The symbol for the instances cache
 * @param startOffset - The start offset of the range to purge
 * @param size - The size of the range to purge
 */
export function purgeInstances(
  memory: any[],
  instancesSymbol: symbol,
  startOffset: number,
  size: number,
): void {
  const cache = (memory as any)[instancesSymbol] as InstancesCache;
  if (!cache || !(cache instanceof Map)) return;

  const endOffset = startOffset + size;

  for (const abs of cache.keys()) {
    if (typeof abs === 'number' && abs >= startOffset && abs < endOffset) {
      cache.delete(abs);
    }
  }
}

// Export construction depth and zombie access flag for internal use
// These are used by accessor.ts for zombie protection checks
export const getConstructionDepth = () => CONSTRUCTION_DEPTH;
export const setConstructionDepth = (depth: number) => {
  CONSTRUCTION_DEPTH = depth;
};
export const getAllowZombieAccess = () => ALLOW_ZOMBIE_ACCESS;
export const setAllowZombieAccess = (allow: boolean) => {
  ALLOW_ZOMBIE_ACCESS = allow;
};
