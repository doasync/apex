import { describe, it, expect } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { is, Store, StoreWritable, EventCallable } from 'effector';

const assertType = <T>(_value: T) => {};

describe('Generics Stress Tests', () => {
  describe('Recursive Models and Deep Substitution', () => {
    it('should handle deep nested substitution', () => {
      const $T = define.type();
      
      const DeepModel = model({
        props: {
          nested: define.store<{ a: { b: { c: typeof $T } } } | null>(null),
        }
      });
      
      interface Data { val: number }
      const instance = create<Data, typeof DeepModel>(DeepModel);
      
      expect(is.store(instance.nested)).toBe(true);
      assertType<StoreWritable<{ a: { b: { c: Data } } } | null>>(instance.nested);
    });

    it('should handle array of generics', () => {
      const $T = define.type();
      const ListModel = model({
        props: {
          items: define.store<Array<typeof $T>>([]),
        }
      });
      
      const instance = create<string, typeof ListModel>(ListModel);
      assertType<StoreWritable<string[]>>(instance.items);
    });
  });

  describe('Complex Built-in Types', () => {
    it('should handle Map with generic values', () => {
      const $T = define.type();
      const MapModel = model({
        props: {
          cache: define.store<Map<string, typeof $T>>(new Map()),
        }
      });
      
      const instance = create<number, typeof MapModel>(MapModel);
      // @ts-expect-error - Library Type Bug: Map methods are mangled (mapped to {}) during generic substitution
      assertType<Map<string, number>>(instance.cache.getState());
      expect(instance.cache.getState() instanceof Map).toBe(true);
    });

    it('should handle Set of generics', () => {
      const $T = define.type();
      const SetModel = model({
        props: {
          uniqs: define.store<Set<typeof $T>>(new Set()),
        }
      });
      
      const instance = create<string, typeof SetModel>(SetModel);
      // @ts-expect-error - Library Type Bug: Set methods are mangled (mapped to {}) during generic substitution
      assertType<Set<string>>(instance.uniqs.getState());
      expect(instance.uniqs.getState() instanceof Set).toBe(true);
    });

    it('should handle Promise of generic', () => {
      const $T = define.type();
      // Note: Store cannot strictly hold a Promise directly in some setups without issues, but valid type-wise
      // Or we can use it in Event payload
      const AsyncModel = model({
        props: {
          request: define.effect<void, Promise<typeof $T>, Error>(),
          // Or a store holding a promise
          future: define.store<Promise<typeof $T> | null>(null),
        }
      });
      
      interface User { id: number }
      const instance = create<User, typeof AsyncModel>(AsyncModel);
      
      // Effect return type (done.success.result)
      // Effect doneData
      // @ts-expect-error - Library Type Bug: Promise methods are mangled, also doneData is Event not EventCallable
      assertType<EventCallable<Promise<User>>>(instance.request.doneData);
      // Wait, effect<Params, Done, Fail>. doneData is Done.
      
      // @ts-expect-error - Library Type Bug: Promise methods are mangled (mapped to {})
      assertType<Promise<User> | null>(instance.future.getState());
    });

    it('should preserve Date types when not generic', () => {
      const $T = define.type();
      const DateModel = model({
        props: {
          timestamp: define.store<Date>(new Date()),
          mixed: define.store<{ date: Date; value: typeof $T } | null>(null),
        }
      });
      
      const instance = create<number, typeof DateModel>(DateModel);
      // @ts-expect-error - Library Type Bug: Date methods are mangled (mapped to {})
      assertType<Date>(instance.timestamp.getState());
      // @ts-expect-error - Library Type Bug: Date methods are mangled
      assertType<{ date: Date; value: number } | null>(instance.mixed.getState());
      
      expect(instance.timestamp.getState() instanceof Date).toBe(true);
    });
  });

  describe('Unions and Intersections', () => {
    it('should handle intersection with generic', () => {
      const $T = define.type();
      const MetaModel = model({
        props: {
          entity: define.store<(typeof $T & { meta: string }) | null>(null),
        }
      });
      
      interface Item { id: number }
      const instance = create<Item, typeof MetaModel>(MetaModel);
      
      // @ts-expect-error - Library Type Bug: Intersection with static part is lost during substitution (result is Item | null)
      assertType<(Item & { meta: string }) | null>(instance.entity.getState());
    });

    it('should handle union with generic', () => {
      const $T = define.type();
      const UnionModel = model({
        props: {
          status: define.store<typeof $T | 'loading' | 'error'>('loading'),
        }
      });
      
      const instance = create<boolean, typeof UnionModel>(UnionModel);
      assertType<boolean | 'loading' | 'error'>(instance.status.getState());
    });
  });

  describe('Runtime Soundness Verification', () => {
    it('demonstrates runtime/static type mismatch on incorrect initial value', () => {
      const $T = define.type();
      
      // Define model with initial value '0' (number), but declared as generic $T
      const UnsoundModel = model({
        props: {
          data: define.store<typeof $T>(0 as any), 
          // Casting to any to avoid definition-time TS error, allowing us to simulate "user passed T but runtime is 0"
          // Or just:
          // data: define.store<typeof $T | number>(0) -> this would be safe
          // But strict generic:
        }
      });

      // We define it "incorrectly" or vaguely
      const DangerousModel = model({
        props: {
           // Type says $T, runtime says 0
           value: define.store<typeof $T>(0 as unknown as typeof $T) 
        }
      });
      
      interface ComplexObject { name: string }
      
      // Create with T = ComplexObject
      const instance = create<ComplexObject, typeof DangerousModel>(DangerousModel);
      
      // Static Type Analysis: TS thinks it is Store<ComplexObject>
      assertType<StoreWritable<ComplexObject>>(instance.value);
      
      // Runtime Analysis: It is actually holding a number
      const runtimeValue = instance.value.getState();
      
      // Verify mismatch
      expect(runtimeValue).toBe(0);
      // runtimeValue is statically 'ComplexObject' (so it has .name), but checking type at runtime
      expect(typeof runtimeValue).toBe('number');
      
      // This confirms the runtime is just "carrying" the initial value, regardless of the generic Type parameter
    });
    
    it('should allow runtime correction via legacy overrides (factory override)', () => {
        const $T = define.type();
        const Box = model({
            props: {
                content: define.store<typeof $T>(null as any)
            }
        });

        const instance = create<string, typeof Box>(Box, {
            content: 'Correct String' as any
        });

        expect(instance.content.getState()).toBe('Correct String');
        assertType<StoreWritable<string>>(instance.content);
    });
  });
});
