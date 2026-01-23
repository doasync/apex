import {
  createStore,
  createEvent,
  createEffect,
  is,
  sample,
  Store,
  withRegion,
  createNode,
  clearNode,
} from 'effector';
import { Model, ModelInstance, InferInstance, INSTANCES } from './model';

// ============================================================================
// 1. Factory - create() (Harvard Architecture - Flat Memory Layout)
// ============================================================================

/**
 * Creates an instance of a model with Harvard Architecture optimizations.
 */
export function create<M extends Model<any, any, any, any>>(
  modelDef: M,
  overrides: any = {},
): InferInstance<M> {
  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  const instances: Record<string, any> = {};
  (mem as any)[INSTANCES] = instances;
  const inst = new desc.AccessorClass(mem, 0);

  const walk = (m: Model<any, any, any, any>, offset: number, o: any) => {
    const d = m.$descriptor;
    if (!d || !d.id) return; // Skip if no descriptor (dummy models)

    const cacheKey = `${offset}_${d.id}`;
    let currentInst = instances[cacheKey];
    if (!currentInst) {
      currentInst = new d.AccessorClass(mem, offset);
      instances[cacheKey] = currentInst;
    }

    // 1. Hydrate Props
    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.props?.[k] ?? o?.[k];

      if (f.kind === 'store' || f.kind === 'array') {
        const initial =
          val !== undefined
            ? is.unit(val)
              ? val
              : createStore(val, { name: k })
            : createStore(f.initial, { name: k });
        mem[offset + f.offset] = initial;
        Object.defineProperty(currentInst, k, {
          value: initial,
          enumerable: true,
          configurable: true
        });
      } else if (f.kind === 'event') {
        const ev = val || createEvent(k);
        mem[offset + f.offset] = ev;
        Object.defineProperty(currentInst, k, {
          value: ev,
          enumerable: true,
          configurable: true
        });
      } else if (f.kind === 'effect') {
        const fx = val || createEffect(k);
        mem[offset + f.offset] = fx;
        Object.defineProperty(currentInst, k, {
          value: fx,
          enumerable: true,
          configurable: true
        });
      } else {
        const v = val !== undefined ? val : f.initial;
        mem[offset + f.offset] = v;
        Object.defineProperty(currentInst, k, {
          value: v,
          enumerable: true,
          configurable: true
        });
      }
    }

    // 2. Hydrate Units
    if (m._config.units) {
      for (const k in d.units) {
        walk(m._config.units[k], offset + d.units[k].offset, o?.units?.[k]);
      }
    }

    // 3. Hydrate Modes
    if (m._config.modes) {
      for (const gn in d.modes) {
        const group = d.modes[gn];
        const groupDef = m._config.modes[gn];

        const $activeMode = createStore<string | null>(null, {
          name: `${d.id}_${gn}_active`,
        });

        const activeModeKey = `${offset}_am_${gn}_${d.id}`;
        instances[activeModeKey] = $activeMode;

        // Legacy Device.power.activeVariant support
        if (!currentInst.hasOwnProperty('activeVariant')) {
          Object.defineProperty(currentInst, 'activeVariant', {
             get: () => $activeMode,
             configurable: true
          });
        }

        const source = groupDef.source(currentInst.props);
        const $source = is.unit(source) ? (source as Store<any>) : createStore(source);

        sample({
          clock: $source,
          fn: (val) => {
            if (groupDef.match) return groupDef.match(val);
            if (typeof val === 'string' && val in groupDef.cases) return val;
            if (typeof val === 'boolean' && String(val) in groupDef.cases)
              return String(val);
            return null;
          },
          target: $activeMode,
        });

        // Initialize active mode
        const initialVal = $source.getState();
        const initialMode = groupDef.match
          ? groupDef.match(initialVal)
          : initialVal in groupDef.cases
            ? initialVal
            : typeof initialVal === 'boolean' && String(initialVal) in groupDef.cases
              ? String(initialVal)
              : null;
        
        if (initialMode) {
          ($activeMode as any).setState?.(initialMode);
        }

        for (const cn in group.cases) {
          const caseModel = m._config.modes[gn].cases[cn];
          const caseOffset = group.cases[cn].offset;
          
          const region = createNode();

          sample({
            clock: $activeMode as any,
            target: createEvent(), // Placeholder to satisfy signature
            filter: (mode: any) => mode === cn,
          });
          // Actually we need to run logic. Effector sample doesn't have fn-only signature without target.
          // But we can use watch.
          $activeMode.watch((mode) => {
             if (mode === cn) {
                withRegion(region, () => {
                   walk(caseModel, offset + caseOffset, o?.modes?.[gn]?.[cn]);
                });
             } else {
                clearNode(region);
             }
          });

          // Initial walk
          if ($activeMode.getState() === cn) {
            withRegion(region, () => {
              walk(caseModel, offset + caseOffset, o?.modes?.[gn]?.[cn]);
            });
          } else {
             // Still walk to initialize memory, but logic will be cleared by region if needed?
             // Actually Harvard Architecture says memory is static.
             walk(caseModel, offset + caseOffset, o?.modes?.[gn]?.[cn]);
          }
        }
      }
    }

    // 4. Run Impl
    const impl = m._config.impl as any;
    if (impl) {
       if (typeof impl === 'function') {
         const result: any = impl({ scope: currentInst });
         if (result && typeof result === 'object' && !('__LOCK__' in result)) {
           for (const k in result) {
             const val = result[k];
             if (currentInst.hasOwnProperty(k)) {
                currentInst[k] = val;
             } else {
                Object.defineProperty(currentInst, k, {
                  value: val,
                  enumerable: true,
                  configurable: true,
                  writable: true
                });
             }
           }
         }
       } else if (typeof impl === 'object') {
         for (const gn in impl) {
           const groupImpl = impl[gn];
           const activeModeKey = `${offset}_am_${gn}_${d.id}`;
           const $activeMode = instances[activeModeKey];

           for (const cn in groupImpl) {
             const caseImpl = groupImpl[cn];
             const region = createNode();

             $activeMode.watch((mode: any) => {
               if (mode === cn) {
                 const caseInst = currentInst.modes[gn][cn];
                 withRegion(region, () => {
                   const result: any = caseImpl({ scope: caseInst });
                   if (result && typeof result === 'object') {
                     for (const k in result) {
                       const val = result[k];
                       Object.defineProperty(caseInst, k, {
                         value: val,
                         enumerable: true,
                         configurable: true,
                         writable: true
                       });
                     }
                   }
                 });
               } else {
                 clearNode(region);
               }
             });
           }
         }
       }
    }
  };

  walk(modelDef, 0, overrides);
  return inst as any;
}
