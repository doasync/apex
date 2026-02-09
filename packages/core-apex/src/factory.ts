import {
  createStore,
  createEvent,
  createEffect,
  is,
  sample,
  combine,
  createNode,
  withRegion,
  type Store,
  type Event,
  type Effect,
  type Unit,
  type StoreWritable,
  type EventCallable,
} from 'effector';

import type {
  Model,
  AnyModel,
  PortDirection,
  ModelDescriptor,
  InferInstance,
  MappedModel,
  CreateOptions,
  UnionManagerMetadata,
  GroupManagerMetadata,
  UnionDefinition,
  GroupDefinition,
} from './types';
import {
  RAW_UNIT,
  INSTANCES,
  CONTROLLERS,
  MANAGERS,
  type InstancesCache,
  type ManagersCache,
  LifecycleCtrl,
  safeUnit,
  setConstructionDepth,
  getConstructionDepth,
  getExecutingCtrl,
  CONTROLLERS as CONTROLLERS_SYM,
  RuntimePanic,
  UNREACHABLE,
  _INTERNALS,
  guardStore,
  guardAction,
  guardEvent,
  guardEffect,
} from './lifecycle';

import { createNoopUnit } from './noop';
import { analyzeModel } from './descriptor';

interface MaterializationContext {
  memory: any[];
  instancesCache: InstancesCache;
  controllersCache: Map<number, any>;
  managersCache: ManagersCache;
  parentOffset: number;
  rootController: any;
  injectModeDependenciesInstance?: any;
  config: any; // Track the create config to identify shared deps
  overrideInitials: Record<string, any>; // Track initial overrides for unions/groups
}

/**
 * Store synchronization tracking for cleanup on disable.
 * Each entry contains the child store and its subscription to parent updates.
 */
interface StoreSync {
  childStore: Store<any>;
  unsub: () => void;
}

interface MaterializedModel {
  instance: any;
  offset: number;
  descriptor: ModelDescriptor;
}

/**
 * Factory - Apex 3.0 Factory class for model instantiation and materialization.
 */
export class Factory {
  private queue: LifecycleCtrl[] = [];
  private isDraining = false;

  constructor() {
    _INTERNALS.enqueueHandler = (ctrl: any) => this.enqueueEnable(ctrl);
    _INTERNALS.drainHandler = () => this.drainQueue();
  }

  create<T1 = any, M extends AnyModel = AnyModel, T2 = any, T3 = any>(
    modelOrConfig: M | CreateOptions<M>,
    options?: Omit<CreateOptions<M>, 'model'>,
  ): InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>> {
    let modelDef: M;
    let finalOptions: any;

    if (
      typeof modelOrConfig === 'object' &&
      modelOrConfig !== null &&
      'model' in modelOrConfig &&
      !('$descriptor' in modelOrConfig)
    ) {
      modelDef = modelOrConfig.model;
      finalOptions = modelOrConfig;
    } else {
      modelDef = modelOrConfig as M;
      finalOptions = options || {};
    }

    // Support deprecated isActive parameter for backward compatibility
    // if options contains isActive, use it
    // Apex 2.0 allowed second arg { isActive: false }
    const isActiveLegacy = (options as any)?.isActive;

    // Check if modelDef is a UnionDefinition or GroupDefinition (direct structural type creation)
    // These don't have $descriptor, they have 'kind' property
    const isUnionDefinition = (def: any): def is UnionDefinition =>
      def && typeof def === 'object' && 'kind' in def && def.kind === 'union';
    const isGroupDefinition = (def: any): def is GroupDefinition =>
      def && typeof def === 'object' && 'kind' in def && def.kind === 'group';

    // Handle direct UnionDefinition or GroupDefinition creation
    // Wrap them in a synthetic model config to leverage existing materialization logic
    if (isUnionDefinition(modelDef) || isGroupDefinition(modelDef)) {
      return this.createStructuralType(
        modelDef as UnionDefinition | GroupDefinition,
        finalOptions,
      ) as InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>>;
    }

    const desc = (modelDef as any).$descriptor;

    // Allocate memory
    const mem = new Array(desc.totalSize);
    // @ts-ignore
    mem[INSTANCES] = new Map() as InstancesCache;
    // @ts-ignore
    mem[CONTROLLERS] = new Map<number, any>();
    // @ts-ignore
    mem[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Root controller
    let shouldActivate = finalOptions?.isActive !== false;
    // Legacy override
    if (isActiveLegacy !== undefined) shouldActivate = isActiveLegacy;

    const rootCtrl = new LifecycleCtrl('root', shouldActivate);
    rootCtrl.isRoot = true;
    // @ts-ignore
    mem[CONTROLLERS].set(0, rootCtrl);

    const parentExecutingCtrl = getExecutingCtrl();
    if (parentExecutingCtrl) {
      parentExecutingCtrl.addChild(rootCtrl);
    }

    const ctx: MaterializationContext = {
      memory: mem,
      // @ts-ignore
      instancesCache: mem[INSTANCES],
      // @ts-ignore
      controllersCache: mem[CONTROLLERS],
      // @ts-ignore
      managersCache: mem[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
      config: finalOptions,
      // Track union/group initial overrides for materialization
      overrideInitials: finalOptions.initial !== undefined ? finalOptions.initial : {},
    };

    const materialized = this.materializeModel(modelDef, ctx, 0, rootCtrl);

    // Identity sharing (Apex 3.0 Advanced Injection)
    this.injectDependenciesRecursive(materialized, finalOptions, desc, ctx, null);

    // Wire impl logic recursively - sets up implFn for all controllers
    this.wireImplRecursive(modelDef, materialized.instance, 0, ctx);

    // Resolve structural initials (Unions/Groups) AFTER wiring impl
    // This ensures implFn is set before we try to activate controllers
    this.resolveStructuralInitials(materialized, finalOptions.initial, ctx);

    if (shouldActivate) {
      rootCtrl.engineEnable(true);
    }

    return materialized.instance;
  }

  private resolveStructuralInitials(
    target: MaterializedModel,
    initial: any,
    ctx: MaterializationContext,
  ): void {
    const desc = target.descriptor;

    for (const unionManager of desc.unionManagers) {
      const managerApi = ctx.managersCache.get(target.offset)?.modes?.[unionManager.key];
      if (managerApi) {
        const initialVariant =
          typeof initial === 'string'
            ? initial
            : initial?.[unionManager.key];
        // Only update if we have a specific initial value to set
        if (initialVariant !== undefined && initialVariant !== managerApi.$current.getState()) {
          managerApi.set(initialVariant);
        }
      }
    }

    for (const groupManager of desc.groupManagers) {
      const managerApi = ctx.managersCache.get(target.offset)?.features?.[groupManager.key];
      if (managerApi) {
        const initialMembers =
          typeof initial === 'object' && initial !== null && !Array.isArray(initial)
            ? initial[groupManager.key]
            : Array.isArray(initial)
              ? initial
              : undefined;
        // Only update if we have a specific initial value to set
        if (initialMembers !== undefined) {
          const currentSet = managerApi.$current.getState();
          const targetSet = Array.isArray(initialMembers)
            ? new Set(initialMembers)
            : initialMembers === true
              ? new Set(Object.keys(groupManager.members))
              : initialMembers === false
                ? new Set<string>()
                : new Set<string>();
          
          // Compare Sets properly to determine if we need to update
          const needsUpdate =
            targetSet.size !== currentSet.size ||
            ![...targetSet].every(key => currentSet.has(key));
          
          if (needsUpdate) {
            if (Array.isArray(initialMembers)) {
              for (const key of initialMembers) managerApi.enable(key);
            } else if (initialMembers === true) {
              managerApi.all(true);
            } else if (initialMembers === false) {
              managerApi.all(false);
            }
          }
        }
      }
    }
  }

  private injectDependenciesRecursive(
    target: MaterializedModel,
    config: any,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
    childKey: string | null,
    parentInfo?: { memory: any[]; offset: number; descriptor: ModelDescriptor },
  ): void {
    // Track whether we actually injected any dependencies for this model
    let injectedAny = false;

    // Track store synchronizations for this target (for cleanup on disable)
    const storeSyncs: StoreSync[] = [];

    // 1. Resolve and inject into units
    for (const key in descriptor.props) {
      const prop = descriptor.props[key];
      if (prop.isDep) {
        const injected = this.resolveDependency(
          key,
          childKey,
          config,
          parentInfo?.memory,
          parentInfo?.offset,
          parentInfo?.descriptor,
        );
        if (injected !== undefined) {
          injectedAny = true;
          const offset = target.offset + prop.offset;
          
          if (prop.kind === 'store' || prop.kind === 'storeWritable') {
            if (is.store(injected)) {
              // STORE ISOLATION: Create a separate store instance for the child
              // and synchronize it from parent via sample (one-way: parent -> child)
              // This prevents UNREACHABLE leaks during mode switching because
              // clearNode on child scope stops the sync, not the parent store
              
              // Extract RAW_UNIT recursively to get the actual store
              let parentStore: any = injected;
              let depth = 0;
              while (parentStore && (parentStore as any)[RAW_UNIT] && depth < 10) {
                parentStore = (parentStore as any)[RAW_UNIT];
                depth++;
              }
              
              // Create child's own store instance (isolated!)
              const ctrl = ctx.controllersCache.get(target.offset);
              // SAFETY: Ensure parentStore is actually a valid store with getState method
              // After RAW_UNIT extraction, parentStore might be undefined or invalid
              const isValidStore = parentStore && typeof parentStore === 'object' &&
                typeof parentStore.getState === 'function';
              const initialState = isValidStore ? parentStore.getState() :
                (typeof injected === 'object' && injected !== null ? (injected as any).defaultState ?? null : null);
              const childStore = createStore(initialState, {
                name: `${key}#${target.offset}`,
                sid: `apex:dep:${target.offset}:${key}`,
              });
              
              // Set up INTERNAL synchronization (parent -> child, one-way)
              // This runs in the child's scope, so clearNode(child.scope) will stop it
              // SAFETY: Only set up sync if parentStore is actually a valid store
              const sync = isValidStore ? sample({
                clock: parentStore,
                target: childStore,
              }) : null;
              
              // Track for cleanup on disable
              // Note: effector's sample returns an object with unsubscribe in newer versions
              // or we can track the stores themselves
              storeSyncs.push({
                childStore,
                unsub: () => {
                  // The sample is registered in the child's scope
                  // clearNode(child.scope) will automatically clean it up
                },
              });
              
              // Wrap with safeUnit for zombie protection
              const proxy = safeUnit(childStore, ctrl, prop.direction === 'bi');
              (proxy as any)[RAW_UNIT] = childStore;
              ctx.memory[offset] = proxy;
            } else if (is.unit(injected)) {
              // For non-store units (events, effects), use identity sharing
              // These are signals, not state, so they don't leak UNREACHABLE
              ctx.memory[offset] = injected;
            } else {
              // Create a new store with the injected value
              const ctrl = ctx.controllersCache.get(target.offset);
              const rawStore = createStore(injected, {
                name: key,
                sid: `apex:dep:${target.offset}:${key}`,
              });
              const proxy = safeUnit(rawStore, ctrl, prop.direction === 'bi');
              (proxy as any)[RAW_UNIT] = rawStore;
              ctx.memory[offset] = proxy;
            }
          } else {
            // For non-store dependencies (events, effects, actions), use identity sharing
            ctx.memory[offset] = injected;
          }
        }
      }
    }

    // Store synchronizations on the controller for cleanup on disable
    if (storeSyncs.length > 0) {
      const ctrl = ctx.controllersCache.get(target.offset);
      if (ctrl) {
        ctrl.storeSyncs = storeSyncs;
      }
    }

    // Build parent info for children (this model becomes their parent)
    const currentParentInfo = { memory: ctx.memory, offset: target.offset, descriptor };

    // 2. Recurse into Child Models (Static Features)
    for (const key in descriptor.props) {
      const prop = descriptor.props[key];
      if (prop.kind === 'model' && prop.model) {
        const childOffset = target.offset + prop.offset;
        const childInstance = ctx.memory[childOffset];
        const childDesc = (prop.model as any).$descriptor;
        this.injectDependenciesRecursive(
          { instance: childInstance, offset: childOffset, descriptor: childDesc },
          config,
          childDesc,
          ctx,
          key,
          currentParentInfo,
        );
      }
    }

    // 3. Recurse into Union Variants
    for (const manager of descriptor.unionManagers) {
      // Build the path prefix for nested deps resolution
      // e.g., if childKey is "u", then variant path is "u.variantKey"
      const pathPrefix = childKey ? `${childKey}.` : '';
      
      for (const vKey in manager.variants) {
        const variant = manager.variants[vKey];
        const vOffset = target.offset + variant.offset;
        const vInstance = ctx.memory[vOffset];
        // Use full path for nested deps: "parent.child.variant"
        const variantPath = childKey ? `${childKey}.${vKey}` : vKey;
        
        // Track if this variant needs deps before injection
        const vCtrl = ctx.controllersCache.get(vOffset);
        const vNeedsDeps = vCtrl?.needsDeps;
        
        this.injectDependenciesRecursive(
          { instance: vInstance, offset: vOffset, descriptor: variant.descriptor },
          config,
          variant.descriptor,
          ctx,
          variantPath,
          currentParentInfo,
        );
        
        // APEX 3.2: Reset needsDeps flag on variant controllers after deps are injected
        // This is critical for union variants created via create() with sharedDeps
        const vCtrlAfter = ctx.controllersCache.get(vOffset);
        if (vCtrlAfter && vNeedsDeps && vCtrlAfter.needsDeps) {
          vCtrlAfter.needsDeps = false;
        }
      }
    }

    // 4. Recurse into Group Members
    for (const manager of descriptor.groupManagers) {
      // Build the path prefix for nested deps resolution
      const pathPrefix = childKey ? `${childKey}.` : '';
      
      for (const mKey in manager.members) {
        const member = manager.members[mKey];
        const mOffset = target.offset + member.offset;
        const mInstance = ctx.memory[mOffset];
        // Use full path for nested deps: "parent.child.member"
        const memberPath = childKey ? `${childKey}.${mKey}` : mKey;
        
        // Track if this member needs deps before injection
        const mCtrl = ctx.controllersCache.get(mOffset);
        const mNeedsDeps = mCtrl?.needsDeps;
        
        this.injectDependenciesRecursive(
          { instance: mInstance, offset: mOffset, descriptor: member.descriptor },
          config,
          member.descriptor,
          ctx,
          memberPath,
          currentParentInfo,
        );
        
        // APEX 3.2: Reset needsDeps flag on member controllers after deps are injected
        // This is critical for group members created via create() with sharedDeps
        const mCtrlAfter = ctx.controllersCache.get(mOffset);
        if (mCtrlAfter && mNeedsDeps && mCtrlAfter.needsDeps) {
          mCtrlAfter.needsDeps = false;
        }
      }
    }

    // APEX 3.2: Clear needsDeps flag after successful dependency injection
    // This is needed for models that were materialized with deps but had them resolved
    // Only clear if we actually injected something for this specific model
    const targetCtrl = ctx.controllersCache.get(target.offset);
    if (targetCtrl && targetCtrl.needsDeps && injectedAny) {
      targetCtrl.needsDeps = false;
    }
  }

  private resolveDependency(
    reqName: string,
    childKey: string | null,
    config: any,
    parentMemory?: any[],
    parentOffset?: number,
    parentDescriptor?: ModelDescriptor,
  ): any {
    console.log(`[resolveDependency] reqName=${reqName}, childKey=${childKey}, hasConfig=${!!config}, hasSharedDeps=${!!config?.sharedDeps}`);
    // Handle nested path like "u.deep.$value" or "parent.child.variant"
    if (childKey) {
      const keys = childKey.split('.');
      
      // First try to find specific deps at the nested path: deps[key1][key2]...[reqName]
      let current = config.deps;
      for (const key of keys) {
        if (current && typeof current === 'object' && key in current) {
          current = current[key];
        } else {
          current = undefined;
          break;
        }
      }
      
      // If we found the specific dep at the nested path, return it
      if (current && typeof current === 'object' && reqName in current) {
        return current[reqName];
      }
      
      // Check for variant/member specific deps at the last segment
      // e.g., for childKey "u.A", check deps.A.$ext
      const lastSegment = keys[keys.length - 1];
      if (config.deps?.[lastSegment]?.[reqName]) {
        return config.deps[lastSegment][reqName];
      }
    }
    
    // Fallback to flat resolution for backward compatibility
    if (childKey && config.deps?.[childKey]?.[reqName]) return config.deps[childKey][reqName];
    if (config.deps?.[reqName]) return config.deps[reqName];
    
    // CRITICAL: Check sharedDeps for all children (union variants and group members)
    // sharedDeps should be inherited by all children regardless of childKey
    if (config.sharedDeps?.[reqName]) {
      console.log(`[resolveDependency] Found in sharedDeps: ${reqName}`);
      return config.sharedDeps[reqName];
    }
    
    if (config.props?.[reqName]) return config.props[reqName];
    
    // Auto-resolve from parent's API stores if name matches
    if (parentDescriptor && parentMemory && parentOffset !== undefined) {
      const parentProp = parentDescriptor.props[reqName];
      if (parentProp && !parentProp.isDep && (parentProp.kind === 'store' || parentProp.kind === 'storeWritable')) {
        return parentMemory[parentOffset + parentProp.offset];
      }
    }
    
    return undefined;
  }

  private enqueueEnable(ctrl: LifecycleCtrl) {
    this.queue.push(ctrl);
    this.drainQueue();
  }

  private drainQueue() {
    if (this.isDraining) return;
    if (_INTERNALS.isQueueProcessing) return;

    this.isDraining = true;
    try {
      while (this.queue.length > 0) {
        const ctrl = this.queue.shift();
        if (ctrl) ctrl.engineEnable();
      }
    } finally {
      this.isDraining = false;
    }
  }

  private materializeModel(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): MaterializedModel {
    const desc = (modelDef as any).$descriptor;
    ctrl.descriptor = desc;
    ctx.controllersCache.set(offset, ctrl);

    this.materializeApi(modelDef, ctx, offset, ctrl);

    const instance = new desc.AccessorClass(ctx.memory, offset, ctrl);

    return {
      instance,
      offset,
      descriptor: desc,
    };
  }

  private wireImplRecursive(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = (modelDef as any).$descriptor;
    const config = (modelDef as any)._config || {};

    // Post-order traversal (Bottom-up wiring)
    // We recurse into children FIRST, so that their implFns are attached
    // BEFORE the parent attempts to enable them during its Initial Sweep.

    for (const key in desc.props) {
      const propDef = desc.props[key];
      if (propDef.kind === 'model' && propDef.model) {
        const nestedOffset = offset + propDef.offset;
        const nestedInstance = ctx.memory[nestedOffset];
        if (nestedInstance) {
          this.wireImplRecursive(propDef.model, nestedInstance, nestedOffset, ctx);
        }
      }
    }

    for (const manager of desc.unionManagers) {
      const unionDef = (desc.props[manager.key] as any).union;
      for (const vKey in manager.variants) {
        const variant = manager.variants[vKey];
        const vOffset = offset + variant.offset;
        const vInstance = ctx.memory[vOffset];
        const vModelDef = unionDef.variants[vKey];
        if (vInstance && vModelDef) {
          // For union variants, pass the parent's config so sharedDeps are available
          // Create a synthetic config that merges parent's sharedDeps with variant-specific deps
          // FIX: Extract variant-specific deps from nested config structure
          // e.g., if ctx.config.deps = { withDeps: { $score: ... } }, extract { $score: ... } for 'withDeps' variant
          const parentDeps = ctx.config?.deps || {};
          const variantSpecificDeps = parentDeps[vKey] || {};
          const variantConfig = {
            ...vModelDef._config,
            deps: { ...variantSpecificDeps, ...ctx.config?.sharedDeps, ...config.deps },
            sharedDeps: ctx.config?.sharedDeps,
          };
          console.log(`[wireImplRecursive] variant ${vKey}: merging deps, parentDeps keys: ${Object.keys(parentDeps).join(',')}, variantSpecificDeps keys: ${Object.keys(variantSpecificDeps).join(',')}`);
          const vModelWithConfig = { ...vModelDef, _config: variantConfig };
          this.wireImplRecursive(vModelWithConfig, vInstance, vOffset, ctx);
        }
      }
    }

    for (const manager of desc.groupManagers) {
      const groupDef = (desc.props[manager.key] as any).group;
      for (const mKey in manager.members) {
        const member = manager.members[mKey];
        const mOffset = offset + member.offset;
        const mInstance = ctx.memory[mOffset];
        const mModelDef = groupDef.members[mKey];
        if (mInstance && mModelDef) {
          // For group members, pass the parent's config so sharedDeps are available
          // Create a synthetic config that merges parent's sharedDeps with member-specific deps
          // FIX: Extract member-specific deps from nested config structure
          // e.g., if ctx.config.deps = { needsDeps: { $input: ... } }, extract { $input: ... } for 'needsDeps' member
          const parentDeps = ctx.config?.deps || {};
          const memberSpecificDeps = parentDeps[mKey] || {};
          const memberConfig = {
            ...mModelDef._config,
            deps: { ...memberSpecificDeps, ...ctx.config?.sharedDeps, ...config.deps },
            sharedDeps: ctx.config?.sharedDeps,
          };
          console.log(`[wireImplRecursive] member ${mKey}: merging deps, parentDeps keys: ${Object.keys(parentDeps).join(',')}, memberSpecificDeps keys: ${Object.keys(memberSpecificDeps).join(',')}`);
          const mModelWithConfig = { ...mModelDef, _config: memberConfig };
          this.wireImplRecursive(mModelWithConfig, mInstance, mOffset, ctx);
        }
      }
    }

    // Now wire self (Parent), which triggers the Initial Sweep of children
    this.wireImpl(modelDef, instance, offset, ctx);
  }

  private materializeApi(
    modelDef: AnyModel,
    ctx: MaterializationContext,
    offset: number,
    ctrl: any,
  ): void {
    const desc = (modelDef as any).$descriptor;
    for (const key in desc.props) {
      const propDef = desc.props[key];
      const absOffset = offset + propDef.offset;

      if (propDef.kind === 'model' && propDef.model) {
        const nestedModel = propDef.model;
        const nestedDesc = (nestedModel as any).$descriptor;
        
        // APEX 3.2: Handle auto-deferred models
        if (propDef.deferred === true) {
          if (propDef.hasRequiredDeps) {
            // Create "dumb shell" - units exist but impl not wired (deferred: false behavior)
            // This allows accessing units but impl runs only when deps are injected
            const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, false); // Start disabled
            nestedCtrl.needsDeps = true; // Mark as needing deps for activation
            ctrl.addChild(nestedCtrl);
            
            this.materializeModel(nestedModel, ctx, absOffset, nestedCtrl);
            const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, absOffset, nestedCtrl);
            ctx.memory[absOffset] = nestedInstance;
            
            // Skip wiring impl for now - it will be wired when deps are injected
            continue;
          } else {
            // Explicitly deferred but no required deps - skip entirely (must be created in impl)
            continue;
          }
        }
        
        const nestedCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, ctrl.isActive);
        ctrl.addChild(nestedCtrl);

        this.materializeModel(nestedModel, ctx, absOffset, nestedCtrl);
        const nestedInstance = new nestedDesc.AccessorClass(ctx.memory, absOffset, nestedCtrl);
        ctx.memory[absOffset] = nestedInstance;
      } else if (propDef.kind === 'union' && propDef.union) {
        // APEX 3.1: Skip deferred unions - they must be created in impl via create()
        if (propDef.deferred === true) {
          // APEX 3.2: If union has variants that need deps, create a dumb shell
          if (propDef.variantsNeedDeps) {
            // Create dumb shell - variants exist but impl not fully wired
            this.materializeUnion(key, propDef.union, offset, ctx, ctrl, true); // true = shell mode
          }
          continue;
        }
        this.materializeUnion(key, propDef.union, offset, ctx, ctrl);
      } else if (propDef.kind === 'group' && propDef.group) {
        // APEX 3.1: Skip deferred groups - they must be created in impl via create()
        if (propDef.deferred === true) {
          // APEX 3.2: If group has members that need deps, create a dumb shell
          if (propDef.membersNeedDeps) {
            // Create dumb shell - members exist but impl not fully wired
            this.materializeGroup(key, propDef.group, offset, ctx, ctrl, true); // true = shell mode
          }
          continue;
        }
        this.materializeGroup(key, propDef.group, offset, ctx, ctrl);
      } else {
        this.createPrimitiveUnit(key, propDef, absOffset, ctx, ctrl);
      }
    }
  }

  private materializeUnion(
    key: string,
    union: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
    shellMode: boolean = false,
  ): void {
    const modelDesc = ctrl.descriptor as ModelDescriptor;
    const managerMeta = modelDesc.unionManagers.find((m) => m.key === key)!;
    const controllers = (ctx.memory as any)[CONTROLLERS_SYM];
    
    // Use override initial if provided, otherwise fall back to meta.initial
    let overrideInitial = ctx.overrideInitials?.[key];

    // If overrideInitials is a primitive (not an object), use it directly for single unions
    if (overrideInitial === undefined && ctx.overrideInitials && typeof ctx.overrideInitials !== 'object') {
      overrideInitial = ctx.overrideInitials;
    }

    const effectiveInitial = overrideInitial !== undefined
      ? overrideInitial
      : managerMeta.initial;
    
    console.log('[materializeUnion] key:', key, 'overrideInitials:', ctx.overrideInitials, 'overrideInitial:', overrideInitial, 'meta.initial:', managerMeta.initial, 'effectiveInitial:', effectiveInitial);

    // Check if union has explicit deferred: false (not auto-deferred)
    // The deferred flag is on the union definition itself, not on the propDef
    const isExplicitlyNotDeferred = union?.deferred === false;
    console.log(`[materializeUnion] key: ${key}, union?.deferred: ${union?.deferred}, isExplicitlyNotDeferred: ${isExplicitlyNotDeferred}`);

    for (const vKey in managerMeta.variants) {
      const variant = managerMeta.variants[vKey];
      const vOffset = offset + variant.offset;
      // Initialize controller with correct active state
      // This ensures $active store starts with correct value
      const isActive = vKey === effectiveInitial;
      console.log('[materializeUnion] Creating variant:', vKey, 'effectiveInitial:', effectiveInitial, 'isActive:', isActive);
      const vCtrl = new LifecycleCtrl(`${ctrl.name}.${key}.${vKey}`, isActive);
      console.log('[materializeUnion] After creation, vCtrl.isActive:', vCtrl.isActive);
      controllers.set(vOffset, vCtrl);

      const vModel = union.variants[vKey];
      
      // APEX 3.2: Check if variant needs deps
      // In shell mode: Create "dumb shell" (units exist but impl not wired)
      // In normal mode: Mark with needsDeps so Initial Sweep skips them
      // CRITICAL FIX: When deferred: false is explicitly set, DON'T mark needsDeps
      // because the deps might never be provided - the union is a "dumb shell"
      const vConfig = vModel._config || {};
      const hasDeps = vConfig.deps && Object.keys(vConfig.deps).length > 0;
      const hasUnresolvedDeps = hasDeps && Object.keys(vConfig.deps).some((k: string) => {
        const isOptional = vConfig.deps[k]?.optional;
        const isResolved = this.resolveDependency(k, `${key}.${vKey}`, ctx.config) !== undefined;
        return !isOptional && !isResolved;
      });
      // FIX: Set needsDeps if variant has deps AND is not explicitly deferred: false
      // When deferred: false, the union is a "dumb shell" - units exist but impl isn't wired
      if (hasDeps && !isExplicitlyNotDeferred) {
        vCtrl.needsDeps = true; // Mark as needing deps
        // Start disabled - will be activated when deps are injected
        vCtrl.isActive = false;
      }
      
      this.materializeModel(vModel, ctx, vOffset, vCtrl);
      const vInstance = new variant.descriptor.AccessorClass(ctx.memory, vOffset, vCtrl);
      ctx.memory[vOffset] = vInstance;

      // Add variant as child to parent controller
      // For initially active variants, use autoEnable=true so they're enabled when parent is enabled
      // For inactive variants, use autoEnable=false to match the initial state
      // Note: All variants need to be enabled at least once to run their impl functions
      // This is a design choice - we enable all variants to support shared deps
      // BUT: We need the union manager to control which variant is actually active
      // The union manager's sample connections will disable the inactive ones
      ctrl.addChild(vCtrl, false);
    }
    
    // Log state after all variants created
    console.log('[materializeUnion] End of function for key:', key);
    for (const vKey in managerMeta.variants) {
      const variant = managerMeta.variants[vKey];
      const vCtrl = controllers.get(offset + variant.offset) as LifecycleCtrl;
      console.log('  Variant', vKey, 'isActive:', vCtrl.isActive);
    }
  }

  private materializeGroup(
    key: string,
    group: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
    shellMode: boolean = false,
  ): void {
    const modelDesc = ctrl.descriptor as ModelDescriptor;
    const managerMeta = modelDesc.groupManagers.find((m) => m.key === key)!;
    const controllers = (ctx.memory as any)[CONTROLLERS_SYM];
    
    // Use override initial if provided, otherwise fall back to meta.initial
    let overrideInitial = ctx.overrideInitials?.[key];

    // Support direct form for single group: initial: ['A', 'B'] instead of { u: ['A', 'B'] }
    if (overrideInitial === undefined && ctx.overrideInitials && Array.isArray(ctx.overrideInitials)) {
      overrideInitial = ctx.overrideInitials;
    }
    
    // Support direct form for null: initial: null instead of { u: null }
    if (overrideInitial === undefined && ctx.overrideInitials === null) {
      overrideInitial = null;
    }
    
    const effectiveInitial = overrideInitial !== undefined
      ? overrideInitial
      : managerMeta.initial;
    
    // Convert effectiveInitial to Set for easy checking
    const effectiveInitialSet = Array.isArray(effectiveInitial)
      ? new Set(effectiveInitial)
      : effectiveInitial === true
        ? new Set(Object.keys(managerMeta.members))
        : effectiveInitial === false || effectiveInitial === null
          ? new Set<string>()
          : new Set<string>();

    // Check if group has explicit deferred: false (not auto-deferred)
    // The deferred flag is on the group definition itself, not on the propDef
    const isExplicitlyNotDeferred = group?.deferred === false;

    for (const mKey in managerMeta.members) {
      const member = managerMeta.members[mKey];
      const mOffset = offset + member.offset;
      // Initialize controller with correct active state
      // This ensures $active store starts with correct value
      const isActive = effectiveInitialSet.has(mKey);
      const mCtrl = new LifecycleCtrl(`${ctrl.name}.${key}.${mKey}`, isActive);
      controllers.set(mOffset, mCtrl);

      const mModel = group.members[mKey];
      
      // APEX 3.2: Check if member needs deps
      // In shell mode: Create "dumb shell" (units exist but impl not wired)
      // In normal mode: Mark with needsDeps so Initial Sweep skips them
      // CRITICAL FIX: When deferred: false is explicitly set, DON'T mark needsDeps
      // because the deps might never be provided - the group is a "dumb shell"
      const mConfig = mModel._config || {};
      const hasDeps = mConfig.deps && Object.keys(mConfig.deps).length > 0;
      const hasUnresolvedDeps = hasDeps && Object.keys(mConfig.deps).some((k: string) => {
        const isOptional = mConfig.deps[k]?.optional;
        const isResolved = this.resolveDependency(k, `${key}.${mKey}`, ctx.config) !== undefined;
        return !isOptional && !isResolved;
      });
      // FIX: Set needsDeps if member has deps AND is not explicitly deferred: false
      // When deferred: false, the group is a "dumb shell" - units exist but impl isn't wired
      if (hasDeps && !isExplicitlyNotDeferred) {
        mCtrl.needsDeps = true; // Mark as needing deps
        // Start disabled - will be activated when deps are injected
        mCtrl.isActive = false;
      }
      
      this.materializeModel(mModel, ctx, mOffset, mCtrl);
      const mInstance = new member.descriptor.AccessorClass(ctx.memory, mOffset, mCtrl);
      ctx.memory[mOffset] = mInstance;

      // Add member as child to parent controller
      // For initially active members, use autoEnable=true so they're enabled when parent is enabled
      // For inactive members, use autoEnable=false to match the initial state
      // Note: All members need to be enabled at least once to run their impl functions
      // This is a design choice - we enable all members to support shared deps
      ctrl.addChild(mCtrl, false);
    }
    
    // Store effectiveInitial for createGroupManager to use
    // This ensures the Initial Sweep uses the same initial state as materialization
    if (!ctx.managersCache.has(offset)) {
      ctx.managersCache.set(offset, {});
    }
    const existingApis = ctx.managersCache.get(offset)!;
    console.log('[materializeGroup] Storing at offset:', offset, 'key:', key, 'effectiveInitial:', effectiveInitial);
    ctx.managersCache.set(offset, {
      ...existingApis,
      _effectiveGroupInitials: {
        ...(existingApis._effectiveGroupInitials || {}),
        [key]: effectiveInitial,
      },
    });
  }

  private wireImpl(
    modelDef: AnyModel,
    instance: any,
    offset: number,
    ctx: MaterializationContext,
  ): void {
    const desc = (modelDef as any).$descriptor;
    const config = (modelDef as any)._config;
    if (!config) return;

    try {
      setConstructionDepth(1);
      const managerApis: any = { api: {} };

      // Initialize if not present (crucial for recursive post-order traversal)
      if (!ctx.managersCache.has(offset)) {
        ctx.managersCache.set(offset, {});
      }
      const existingApis = ctx.managersCache.get(offset)!;
      // Merge with existing (if any)
      managerApis.modes = { ...(existingApis.modes || {}) };
      managerApis.features = { ...(existingApis.features || {}) };

      for (const meta of desc.unionManagers) {
        // APEX 3.1: Skip deferred unions - they are created in impl via create()
        // APEX 3.2: UNLESS they are auto-deferred (shell mode), in which case we need the manager
        const propDef = desc.props[meta.key];
        console.log(`[wireImpl] union: ${meta.key}, deferred: ${propDef?.deferred}, variantsNeedDeps: ${propDef?.variantsNeedDeps}`);
        if (propDef?.deferred === true && !propDef?.variantsNeedDeps) {
          console.log(`[wireImpl] Skipping deferred union: ${meta.key}`);
          continue;
        }
        managerApis.modes[meta.key] = this.createUnionManager(
          meta,
          offset,
          ctx,
          instance.ctrl,
        );
      }

      for (const meta of desc.groupManagers) {
        // APEX 3.1: Skip deferred groups - they are created in impl via create()
        // APEX 3.2: UNLESS they are auto-deferred (shell mode), in which case we need the manager
        const propDef = desc.props[meta.key];
        console.log(`[wireImpl] group: ${meta.key}, deferred: ${propDef?.deferred}, membersNeedDeps: ${propDef?.membersNeedDeps}`);
        if (propDef?.deferred === true && !propDef?.membersNeedDeps) {
          console.log(`[wireImpl] Skipping deferred group: ${meta.key}`);
          continue;
        }
        managerApis.features[meta.key] = this.createGroupManager(
          meta,
          offset,
          ctx,
          instance.ctrl,
        );
      }

      ctx.managersCache.set(offset, managerApis);

      const depsObj: any = {};
      // Include both instance-specific deps and sharedDeps
      const allDeps = { ...config.deps, ...config.sharedDeps };
      // Track which deps are shared
      const sharedDepsSet = new Set(config.sharedDeps ? Object.keys(config.sharedDeps) : []);
      console.log(`[attachImpl] Building depsObj for ${instance?.ctrl?.name || 'unknown'}, config.deps keys: ${Object.keys(config.deps || {}).join(',')}, allDeps keys: ${Object.keys(allDeps).join(',')}`);
      if (allDeps) {
        for (const key in allDeps) {
          const unit = instance[key];
          // Unwrap safeUnit proxy for Effector internal compatibility
          depsObj[key] = unit?.[RAW_UNIT] || unit;
          console.log(`[attachImpl]   depsObj['${key}'] = ${depsObj[key] ? 'set' : 'undefined'}, instance['${key}'] = ${unit ? 'exists' : 'missing'}`);
        }
      }
      console.log(`[attachImpl] Final depsObj keys for ${instance?.ctrl?.name || 'unknown'}: ${Object.keys(depsObj).join(',')}`);

      const apiObj: any = {};
      // APEX 3.1: Filter out deferred structural types from api parameter
      // Deferred types must be created via create() and returned from impl
      const deferredKeys = desc.deferredKeys || [];
      if (config.api) {
        for (const key in config.api) {
          // Skip deferred structural types - they are NOT available in impl's api
          if (deferredKeys.includes(key)) continue;
          const unit = instance[key];
          apiObj[key] = unit?.[RAW_UNIT] || unit;
        }
      }

      // Create mounted event once, outside implFn so it persists across re-enables
      const mounted = createEvent<void>();

      // APEX 3.1: Create factory function for structural types
      const createFactory = (structuralDef: any, createOptions?: any) => {
        if (!structuralDef || typeof structuralDef !== 'object') {
          throw new Error('[Apex] create() expects a union, group, or model definition');
        }

        // Merge options: parent's sharedDeps are inherited, createOptions.sharedDeps takes precedence
        const mergedOptions = {
          isActive: false,
          ...createOptions,
          // Inherit parent's sharedDeps and merge with child's sharedDeps
          sharedDeps: {
            ...config.sharedDeps,
            ...createOptions?.sharedDeps,
          },
        };

        // Handle union/group creation via createStructuralType
        if (structuralDef.kind === 'union' || structuralDef.kind === 'group') {
          return this.createStructuralType(
            structuralDef,
            mergedOptions
          );
        }

        // Handle model creation via the public create function
        if (structuralDef._config) {
          return this.create({
            model: structuralDef,
            ...mergedOptions,
          });
        }

        throw new Error('[Apex] create() expects a valid union, group, or model definition');
      };

      const context = {
        deps: depsObj,
        api: apiObj,
        __: {
          $active: instance.ctrl.isActiveStore,
          enable: instance.ctrl.enable,
          disable: instance.ctrl.disable,
        },
        mounted,
        create: createFactory,
      };

      // Note: Shared deps connections are automatically scoped by withRegion(scope)
      // in engineEnable. When a variant is disabled, clearNode(scope) removes all
      // connections created during impl execution.

      const implFn = () => {
        const res = config.impl ? config.impl(context) : undefined;
        mounted();

        if (typeof res === 'function') {
          instance.ctrl.registerCleanup(res);
        } else if (res && typeof res === 'object' && !('__LOCK__' in res)) {
          if (typeof res.cleanup === 'function') instance.ctrl.registerCleanup(res.cleanup);
          if (typeof res.destroy === 'function') instance.ctrl.registerCleanup(res.destroy);

          // Validate returned keys against api definition
          // Only keys defined in api OR reserved cleanup/destroy keys are allowed
          const apiKeys = Object.keys(config.api || {});
          const reservedKeys = ['cleanup', 'destroy'];
          const allowedReturnKeys = [...apiKeys, ...reservedKeys];

          for (const key in res) {
            // Skip reserved lifecycle keys
            if (reservedKeys.includes(key)) continue;

            // Check if key is defined in api
            if (!apiKeys.includes(key)) {
              throw new Error(
                `[Apex] Invalid return from impl: key '${key}' is not defined in the model's api. ` +
                `Only keys defined in 'api' can be returned from impl(). ` +
                `Defined keys: [${apiKeys.join(', ') || 'none'}]`
              );
            }

            const val = res[key];
            const allocated = instance[key];
            const propDef = desc.props[key];

            // Handle union returned from impl - wire it to the API property
            if (propDef && propDef.kind === 'union' && val) {
              // Store the returned union instance so API accessor returns it
              Object.defineProperty(instance, key, {
                get() {
                  return val;
                },
                enumerable: true,
                configurable: true,
              });
              continue;
            }

            // Skip group properties - they are accessors that shouldn't be overwritten
            if (propDef && propDef.kind === 'group') {
              continue;
            }

            if (propDef && allocated && val && allocated !== val) {
              const isStore = propDef.kind === 'store' || propDef.kind === 'storeWritable';
              const isEvent =
                propDef.kind === 'event' ||
                propDef.kind === 'eventCallable' ||
                propDef.kind === 'action';

              if (isStore && is.store(val) && is.store(allocated)) {
                sample({
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || (allocated as any),
                } as any);
              } else if (isEvent && is.event(val) && is.event(allocated)) {
                sample({
                  clock: (val as any)[RAW_UNIT] || val,
                  target: (allocated as any)[RAW_UNIT] || (allocated as any),
                } as any);
              }
            }

            Object.defineProperty(instance, key, {
              value: val,
              enumerable: true,
              configurable: true,
              writable: true,
            });
            if (propDef) ctx.memory[offset + propDef.offset] = val;
          }
        }
      };

      instance.ctrl.attachImpl(
        implFn,
        { deps: depsObj },
        ctx.memory,
        offset,
        desc,
        ctx.managersCache,
        sharedDepsSet,
      );

      // Set mounted callback on controller so it's called on every enable
      instance.ctrl.mounted = () => mounted();
    } finally {
      setConstructionDepth(0);
    }
  }

  private createUnionManager(
    meta: UnionManagerMetadata,
    offset: number,
    ctx: MaterializationContext,
    ownerCtrl: LifecycleCtrl,
  ): any {
    const setMode = createEvent<string | null>();
    // Get the initial variant that was already used in materializeUnion
    // Handle both object form { u: 'A' } and primitive form 'A' (for single union)
    let initialOverride = ctx.overrideInitials?.[meta.key];
    // If overrideInitials is a primitive (not an object), use it directly for single unions
    if (initialOverride === undefined && ctx.overrideInitials && typeof ctx.overrideInitials !== 'object') {
      initialOverride = ctx.overrideInitials;
    }
    const initialVariant = initialOverride !== undefined
      ? initialOverride
      : meta.initial === undefined ? null : meta.initial;
    const $current = createStore<string | null>(initialVariant, {
      sid: `apex:union:${offset}:${meta.key}:$current`,
    });

    // Get valid variant keys for validation
    const validVariantKeys = Object.keys(meta.variants);

    // Initial Sweep: Enable all variants once to run their impl and set up connections.
    // This ensures that shared dependencies connections are created in sharedScope.
    // We do this BEFORE setting up the switcher logic to avoid race conditions.
    // APEX 3.2: Skip variants that need deps - they'll be enabled when deps are injected.
    const controllersMap = (ctx.memory as any)[CONTROLLERS_SYM];
    
    // Get the propDef to check if variants need deps
    const modelDesc = ctx.controllersCache.get(offset)?.descriptor as ModelDescriptor | undefined;
    const propDef = modelDesc?.props[meta.key];
    const hasVariantsNeedDeps = (propDef as any)?.variantsNeedDeps;
    
    // Initial Sweep: Enable only the initial variant to run its impl and set up connections.
    // APEX 3.1: We mark sweep as in progress to ensure connections are tracked.
    // APEX 3.2: If variantsNeedDeps is true, skip the Initial Sweep entirely.
    // The variants will be enabled when create() is called with sharedDeps in impl.
    if (!hasVariantsNeedDeps && initialVariant) {
      const initialV = meta.variants[initialVariant];
      if (initialV) {
        const vCtrl = controllersMap.get(offset + initialV.offset) as LifecycleCtrl;
        vCtrl.isSweepInProgress = true;
        // Only enable the initial variant, not all variants
        if (!vCtrl.needsDeps) {
          vCtrl.engineEnable(true);
        }
        vCtrl.isSweepInProgress = false;
      }
    }

    // End of Initial Sweep - only if we did the sweep
    // When variants need deps, we still need to enable the initial variant after deps are injected
    if (hasVariantsNeedDeps) {
      // APEX 3.2: When skipping Initial Sweep (variantsNeedDeps=true),
      // we still need to enable the initial variant since its deps are now resolved.
      // This ensures the initial variant is active for tests that expect it.
      // CRITICAL: Only enable if the variant doesn't need deps (deps already injected)
      if (initialVariant) {
        const initialV = meta.variants[initialVariant];
        if (initialV) {
          const initialCtrl = controllersMap.get(offset + initialV.offset) as LifecycleCtrl;
          // Only enable if not already active AND doesn't need deps
          if (initialCtrl && !initialCtrl.isActive && !initialCtrl.needsDeps) {
            initialCtrl.engineEnable(true);
          }
        }
      }
    }

    // Map to store custom enable events for each variant
    const variantEnableEvents = new Map<string, Event<void>>();

    for (const vKey in meta.variants) {
      const variant = meta.variants[vKey];
      const vCtrl = controllersMap.get(offset + variant.offset) as LifecycleCtrl;

      console.log('[createUnionManager] Setting up samples for variant:', vKey, 'ctrl:', vCtrl.name);

      // Atomic switching: Use beforeEnable to disable all other variants synchronously.
      // This is the CRITICAL part for APEX 3.1: ensure old mode teardown happens BEFORE new mode impl.
      // beforeEnable is triggered at the very start of engineEnable().
      vCtrl.beforeEnable.watch(() => {
        console.log('[union atomic switch] Variant', vKey, 'beforeEnable - disabling all others synchronously BEFORE impl');
        for (const otherKey in meta.variants) {
          if (otherKey !== vKey) {
            const otherVariant = meta.variants[otherKey];
            const otherCtrl = controllersMap.get(offset + otherVariant.offset) as LifecycleCtrl;
            if (!otherCtrl.needsDeps && otherCtrl.isActive) {
              console.log('[union atomic switch] Disabling', otherKey, 'synchronously');
              // 1. Mark as inactive immediately
              otherCtrl.isActive = false;
              otherCtrl.setActivated(false);
              // 2. Trigger teardown synchronously BEFORE the new variant enables
              otherCtrl.triggerTeardownSync();
              // 3. Perform standard engine disable (cleanup scope, etc.)
              otherCtrl.engineDisable();
            }
          }
        }
      });

      // Watch the enable/disable events for debugging
      vCtrl.enable.watch(() => console.log('[vCtrl.enable WATCH]', vKey, 'enabled'));
      vCtrl.disable.watch(() => console.log('[vCtrl.disable WATCH]', vKey, 'disabled'));

      sample({
        clock: setMode,
        filter: (next) => {
          const isValid = validVariantKeys.includes(next || '');
          const result = isValid && next === vKey;
          console.log('[union sample] enable filter:', next, '===', vKey, '?', result, 'isValid:', isValid);
          return result;
        },
        // Prepend handles the atomic switching, so we just need to trigger the enable event
        target: vCtrl.enable,
      });
      sample({
        clock: setMode,
        filter: (next) => {
          const isValid = validVariantKeys.includes(next || '');
          const result = !isValid || next !== vKey;
          console.log('[union sample] disable filter:', next, '!==', vKey, '?', result);
          return result;
        },
        target: vCtrl.disable,
      });

      sample({
        clock: vCtrl.isActiveStore,
        filter: (active) => active,
        fn: () => vKey,
        target: $current,
      });
    }

    // Validate setMode calls and only update $current for valid variants
    sample({
      clock: setMode,
      filter: (next) => {
        const isValid = next === null || validVariantKeys.includes(next);
        console.log('[union sample] setMode validation:', next, 'isValid:', isValid);
        return isValid;
      },
      target: $current,
    });
    sample({ clock: ownerCtrl.disable, fn: () => null, target: setMode });

    return { $current, set: setMode };
  }

  private createGroupManager(
    meta: GroupManagerMetadata,
    offset: number,
    ctx: MaterializationContext,
    ownerCtrl: LifecycleCtrl,
  ): any {
    // Get the effective initial from the cache (set by materializeGroup)
    // This ensures we use the same initial state that was used during materialization
    const cachedApis = ctx.managersCache.get(offset);
    let effectiveInitial = cachedApis?._effectiveGroupInitials?.[meta.key];
    
    // Support direct form for single group: initial: ['A', 'B'] instead of { u: ['A', 'B'] }
    if (effectiveInitial === undefined && ctx.overrideInitials && Array.isArray(ctx.overrideInitials)) {
      effectiveInitial = ctx.overrideInitials;
    }
    
    // Support direct form for null: initial: null instead of { u: null }
    if (effectiveInitial === undefined && ctx.overrideInitials === null) {
      effectiveInitial = null;
    }
    
    console.log('[createGroupManager] offset:', offset, 'meta.key:', meta.key, 'effectiveInitial:', effectiveInitial, 'cached:', cachedApis?._effectiveGroupInitials);
    
    // Compute initialMembers from effectiveInitial
    const initialMembers = Array.isArray(effectiveInitial)
      ? new Set(effectiveInitial)
      : effectiveInitial === true
        ? new Set(Object.keys(meta.members))
        : effectiveInitial === null || effectiveInitial === false
          ? new Set<string>()
          : Array.isArray(meta.initial)
            ? new Set(meta.initial)
            : meta.initial === true
              ? new Set(Object.keys(meta.members))
              : new Set<string>();
    const $current = createStore<Set<string>>(initialMembers, {
      sid: `apex:group:${offset}:${meta.key}:$current`,
    });
    const enable = createEvent<string>();
    const disable = createEvent<string>();
    const all = createEvent<boolean>();

    const controllersMap = (ctx.memory as any)[CONTROLLERS_SYM];

    // Initial Sweep: Enable all members once to run their impl and set up connections.
    // APEX 3.2: Skip members that need deps - they'll be enabled when deps are injected.
    for (const mKey in meta.members) {
      const member = meta.members[mKey];
      const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;
      // Skip members that need deps - they can't run impl yet
      if (mCtrl.needsDeps) continue;
      mCtrl.engineEnable(true);
    }

    // Now disable the ones that shouldn't be active.
    // APEX 3.2: Skip members that need deps - they weren't enabled in the first place
    for (const mKey in meta.members) {
      if (!initialMembers.has(mKey)) {
        const member = meta.members[mKey];
        const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;
        // Skip members that need deps - they weren't enabled
        if (mCtrl.needsDeps) continue;
        mCtrl.engineDisable();
      }
    }

    for (const mKey in meta.members) {
      const member = meta.members[mKey];
      const mCtrl = controllersMap.get(offset + member.offset) as LifecycleCtrl;

      sample({ clock: enable, filter: (key) => key === mKey, target: mCtrl.enable });
      sample({ clock: disable, filter: (key) => key === mKey, target: mCtrl.disable });

      sample({ clock: all, filter: (v) => v === true, target: mCtrl.enable });
      sample({ clock: all, filter: (v) => v === false, target: mCtrl.disable });

      sample({
        clock: mCtrl.isActiveStore,
        source: $current,
        fn: (set, active) => {
          const next = new Set(set);
          if (active) next.add(mKey);
          else next.delete(mKey);
          return next;
        },
        target: $current,
      });
    }

    return { $current, enable, disable, all };
  }

  private injectDependencies(
    target: MaterializedModel,
    dependencies: Record<string, any>,
    descriptor: ModelDescriptor,
    ctx: MaterializationContext,
  ): void {
    // Track shared deps to use the parent controller instead of creating new stores
    const sharedDeps = (ctx.config && (ctx.config as any).sharedDeps) || {};
    // Track whether we actually injected any dependencies
    let injectedAny = false;

    for (const key in dependencies) {
      const propDef = descriptor.props[key];
      if (propDef) {
        const injected = dependencies[key];
        const offset = target.offset + propDef.offset;
        if ((propDef.kind === 'store' || propDef.kind === 'storeWritable') && !is.unit(injected)) {
          const ctrl = ctx.controllersCache.get(target.offset);

          // Check if this dependency is shared (from sharedDeps)
          // If so, we should NOT create a new store but instead inject
          // the existing shared store reference at the parent level
          const isSharedDep = sharedDeps[key];

          if (isSharedDep) {
            // Shared dependency: use parent's controller, don't create a new store
            // For debugging: log shared dependency injection
            ctx.memory[offset] = injected;
            injectedAny = true;
            continue;
          }

          // Check if injected is a safeUnit proxy (has RAW_UNIT symbol)
          // If so, extract the raw unit and use it directly
          const rawUnit = (injected as any)?.[RAW_UNIT];
          if (rawUnit && is.unit(rawUnit)) {
            ctx.memory[offset] = injected;
            injectedAny = true;
            continue;
          }

          // Regular dependency: create a new store with variant's controller
          const rawStore = createStore(injected, {
            name: key,
            sid: `apex:inject:${target.offset}:${key}`,
          });
          const proxy = safeUnit(rawStore, ctrl, propDef.direction === 'bi');
          (proxy as any)[RAW_UNIT] = rawStore;
          ctx.memory[offset] = proxy;
          injectedAny = true;
          continue;
        }
        ctx.memory[offset] = injected;
        injectedAny = true;
      }
    }

    // APEX 3.2: Clear needsDeps flag on the lifecycle controller after successful injection
    // This allows the unit to be properly activated when enable() is called later
    // Only clear if we actually injected something
    const targetCtrl = ctx.controllersCache.get(target.offset);
    if (targetCtrl && targetCtrl.needsDeps && injectedAny) {
      targetCtrl.needsDeps = false;
    }
  }

  /**
   * Creates an instance from a UnionDefinition or GroupDefinition directly.
   * This enables first-class structural type creation via create({ model: UnionDefinition }).
   */
  private createStructuralType(
    definition: UnionDefinition | GroupDefinition,
    options: any,
  ): any {
    // CRITICAL: Save the construction depth BEFORE any nested operations
    // This is needed because when create() is called from within an impl(),
    // the nested engineEnable calls will decrement depth back to 0.
    // We need to restore the parent's depth after we're done.
    const parentDepth = getConstructionDepth();

    // Wrap the structural definition in a synthetic model config
    // The __root key is a convention used by analyzeModel to handle structural types
    // APEX 3.1: Strip deferred flag since we're actively creating this instance
    const definitionWithoutDeferred = { ...definition, deferred: false };
    const syntheticConfig = {
      api: { __root: definitionWithoutDeferred },
    };

    // Create the descriptor for the synthetic model
    const desc = analyzeModel(syntheticConfig);

    // Allocate memory
    const mem = new Array(desc.totalSize);
    // @ts-ignore
    mem[INSTANCES] = new Map() as InstancesCache;
    // @ts-ignore
    mem[CONTROLLERS] = new Map<number, any>();
    // @ts-ignore
    mem[MANAGERS] = new Map<number, any>() as ManagersCache;

    // Determine if instance should be active by default
    const shouldActivate = options?.isActive !== false;

    // Create root controller
    const rootCtrl = new LifecycleCtrl('root', shouldActivate);
    rootCtrl.isRoot = true;
    // @ts-ignore
    mem[CONTROLLERS].set(0, rootCtrl);

    const parentExecutingCtrl = getExecutingCtrl();
    if (parentExecutingCtrl) {
      parentExecutingCtrl.addChild(rootCtrl);
    }

    // Build the context for materialization
    const ctx: MaterializationContext = {
      memory: mem,
      // @ts-ignore
      instancesCache: mem[INSTANCES],
      // @ts-ignore
      controllersCache: mem[CONTROLLERS],
      // @ts-ignore
      managersCache: mem[MANAGERS],
      parentOffset: 0,
      rootController: rootCtrl,
      config: options,
      overrideInitials: options?.initial !== undefined ? options.initial : {},
    };

    // Materialize the synthetic model
    const syntheticModel = { $descriptor: desc, _config: syntheticConfig } as AnyModel;
    const materialized = this.materializeModel(syntheticModel, ctx, 0, rootCtrl);

    // Inject dependencies for all children BEFORE wiring
    // This ensures the injected stores are available when wireImpl creates the deps object
    // Pass null as childKey so deps are resolved from top-level (e.g., deps.paused)
    // rather than requiring the __root wrapper (e.g., deps.__root.paused)
    this.injectDependenciesRecursive(materialized, options, desc, ctx, null);

    // Wire impl logic recursively
    this.wireImplRecursive(syntheticModel, materialized.instance, 0, ctx);

    // Resolve structural initials (initial variant/member selection)
    this.resolveStructuralInitials(materialized, options.initial, ctx);

    // Activate if needed
    if (shouldActivate) {
      rootCtrl.engineEnable(true);
    }

    // Restore the parent's construction depth after all nested enable calls
    // This ensures the parent impl() continues with the correct depth
    setConstructionDepth(parentDepth);

    // Return the __root accessor which contains the union/group API
    // The materialized.instance has __root property pointing to the actual structural type
    return materialized.instance.__root;
  }

  private createPrimitiveUnit(
    key: string,
    propDef: any,
    offset: number,
    ctx: MaterializationContext,
    ctrl: any,
  ): void {
    let unit: any;
    let rawStore: any;
    // Check for prop/api override in the config - this allows runtime correction
    // of generic marker values (T_MARKER) that leak through
    // Support both modern syntax ({ api: { key: value } }) and legacy syntax ({ key: value })
    const overrideValue = ctx.config?.props?.[key]
      ?? ctx.config?.api?.[key]
      ?? ctx.config?.[key];
    const initialValue = overrideValue !== undefined ? overrideValue : (propDef.initial ?? null);
    if (
      propDef.kind === 'store' ||
      propDef.kind === 'storeWritable' ||
      propDef.kind === 'derived'
    ) {
      rawStore = createStore(initialValue, {
        name: propDef.id,
        sid: `apex:unit:${offset}:${propDef.id}`,
      });
      unit = guardStore(rawStore, ctrl, propDef.id || 'store');
      rawStore.on(ctrl.internalReset, () => initialValue);
      rawStore.on(ctrl.teardownTrigger, () => UNREACHABLE);
    } else if (
      propDef.kind === 'event' ||
      propDef.kind === 'eventCallable' ||
      propDef.kind === 'action'
    ) {
      const rawEvent = createEvent({ name: propDef.id });
      unit = guardAction(rawEvent, ctrl, propDef.id || 'action');
    } else if (propDef.kind === 'effect' || propDef.kind === 'effectCallable') {
      const rawEffect = createEffect({ name: propDef.id });
      unit = guardEffect(rawEffect, ctrl, propDef.id || 'effect');
      // Store rawEffect reference for RAW_UNIT
      (unit as any).rawEffect = rawEffect;
    } else {
      ctx.memory[offset] = propDef.initial;
      return;
    }

    if (
      propDef.isDep &&
      propDef.optional &&
      is.store(unit) &&
      (unit as Store<any>).defaultState === null
    ) {
      const noop = createNoopUnit(propDef);
      if (noop) unit = noop;
    }

    const proxy = safeUnit(unit, ctrl, propDef.direction === 'bi');
    if (rawStore) proxy[RAW_UNIT] = rawStore;
    // Also store raw effect for effects
    if ((unit as any).rawEffect) proxy[RAW_UNIT] = (unit as any).rawEffect;
    ctx.memory[offset] = proxy;
  }

  /**
   * APEX 3.2: Check if all required deps for a deferred union can be resolved
   * from sharedDeps. If yes, the union manager should be created.
   */
  private canResolveDeferredUnionDeps(meta: any, propDef: any, config: any): boolean {
    const sharedDeps = config?.sharedDeps || {};
    
    // Get variant models from the union definition stored in propDef
    const unionDef = propDef?.union;
    if (!unionDef?.variants) return false;
    
    for (const vKey in meta.variants) {
      const vModel = unionDef.variants[vKey];
      // If we can't find the model, we can't verify deps - assume not resolvable
      if (!vModel) return false;
      
      const vConfig = vModel._config || {};
      if (!vConfig.deps) continue;
      
      for (const depKey in vConfig.deps) {
        const dep = vConfig.deps[depKey];
        // Skip optional deps
        if (dep?.optional === true) continue;
        
        // Check if dep can be resolved from sharedDeps OR regular deps (including nested paths)
        const fromShared = sharedDeps[depKey] !== undefined;
        const fromRegular = this.resolveDependency(depKey, `${meta.key}.${vKey}`, config) !== undefined;
        
        if (!fromShared && !fromRegular) {
          return false; // Required dep not resolvable
        }
      }
    }
    
    return true;
  }

  /**
   * APEX 3.2: Check if all required deps for a deferred group can be resolved
   * from sharedDeps. If yes, the group manager should be created.
   */
  private canResolveDeferredGroupDeps(meta: any, propDef: any, config: any): boolean {
    const sharedDeps = config?.sharedDeps || {};
    
    // Get member models from the group definition stored in propDef
    const groupDef = propDef?.group;
    if (!groupDef?.members) return false;
    
    for (const mKey in meta.members) {
      const mModel = groupDef.members[mKey];
      // If we can't find the model, we can't verify deps - assume not resolvable
      if (!mModel) return false;
      
      const mConfig = mModel._config || {};
      if (!mConfig.deps) continue;
      
      for (const depKey in mConfig.deps) {
        const dep = mConfig.deps[depKey];
        // Skip optional deps
        if (dep?.optional === true) continue;
        
        // Check if dep can be resolved from sharedDeps OR regular deps (including nested paths)
        const fromShared = sharedDeps[depKey] !== undefined;
        const fromRegular = this.resolveDependency(depKey, `${meta.key}.${mKey}`, config) !== undefined;
        
        if (!fromShared && !fromRegular) {
          return false; // Required dep not resolvable
        }
      }
    }
    
    return true;
  }
}

export const factory = new Factory();

export function create<T1 = any, M extends AnyModel = AnyModel, T2 = any, T3 = any>(
  modelOrConfig: M | CreateOptions<M>,
  options?: Omit<CreateOptions<M>, 'model'>,
): InferInstance<MappedModel<M, { T: T1; U: T2; V: T3 }>> {
  return factory.create<T1, M, T2, T3>(modelOrConfig, options);
}
