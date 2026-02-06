import { describe, it, expectTypeOf, expect } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { unsafeZombieAccess } from '../src/lifecycle';
import { is, StoreWritable, Effect, EventCallable } from 'effector';
import type { Generic } from '../src/types';

describe('Advanced Generic Scenarios', () => {
  // 1. Deep Composition: Verify create<T>(ParentModel) correctly substitutes generics in nested ChildModel
  describe('Deep Composition (features)', () => {
    it('should substitute generics in nested models via features', () => {
      const $T = define.type();

      const ChildModel = model({
        api: {
          value: define.store<typeof $T | null>(null),
          update: define.event<typeof $T>(),
        },
      });

      const ParentModel = model({
        features: {
          child: ChildModel,
        },
      });

      interface User {
        id: number;
        name: string;
      }

      // Instantiate Parent with User type
      const instance = create<User, typeof ParentModel>(ParentModel);

      // Verify Child properties are typed correctly
      expectTypeOf(instance.child.value).toEqualTypeOf<StoreWritable<User | null>>();
      expectTypeOf(instance.child.update).toEqualTypeOf<EventCallable<User>>();

      // Runtime check to ensure structure exists
      expect(is.store(instance.child.value)).toBe(true);
      expect(is.event(instance.child.update)).toBe(true);
    });

    it('should substitute generics in deeply nested models', () => {
      const $T = define.type();

      const Level3 = model({ api: { val: define.store<typeof $T>(0) } });
      const Level2 = model({ features: { deep: Level3 } });
      const Level1 = model({ features: { deeper: Level2 } });

      const instance = create<string, typeof Level1>(Level1);

      unsafeZombieAccess(() => {
        expectTypeOf(instance.deeper.deep.val).toEqualTypeOf<StoreWritable<string>>();
      });
    });
  });

  // 2. Effects: Verify define.effect<$T, $T[], Error>() substitution works
  describe('Effect Generics', () => {
    it('should correctly substitute types in effects (Params, Done, Fail)', () => {
      const $T = define.type();

      const ApiModel = model({
        api: {
          // fetch: params=$T, done=$T[], fail=Error
          fetch: define.effect<typeof $T, (typeof $T)[], Error>(),
        },
      });

      interface Product {
        sku: string;
        price: number;
      }

      const instance = create<Product, typeof ApiModel>(ApiModel);

      expectTypeOf(instance.fetch).toEqualTypeOf<Effect<Product, Product[], Error>>();

      // Verify usage types (implied by above, but being explicit)
      // instance.fetch(product) -> Promise<product[]>
      expectTypeOf(instance.fetch).toBeCallableWith({ sku: '1', price: 10 });
      expectTypeOf(instance.fetch).returns.resolves.toEqualTypeOf<Product[]>();
    });

    it('should handle complex generic shapes in effects', () => {
      const $K = define.type('K');
      const $V = define.type('V');

      // Simulating a Dictionary style generic but utilizing single generic passing for now
      // Assuming the system passes one T, let's make T a structured object
      const $T = define.type();

      const MapperModel = model({
        api: {
          transform: define.effect<{ input: typeof $T }, { output: typeof $T }, string>(),
        },
      });

      const instance = create<number, typeof MapperModel>(MapperModel);

      expectTypeOf(instance.transform).toEqualTypeOf<
        Effect<{ input: number }, { output: number }, string>
      >();
    });
  });

  // 3. Recursive Depth: Verify structure stability
  describe('Recursive/Deep Structures', () => {
    it('should handle deep property nesting with generics', () => {
      // NOTE: This tests type-recursion depth, not necessarily runtime recursion of models (which might loop)
      // We are just nesting objects in props here to see if the substitute helper traverses deep.

      const $T = define.type();

      const DeepPropsModel = model({
        api: {
          deep: define.store<{
            level1: {
              level2: {
                level3: {
                  item: typeof $T;
                };
              };
            };
          } | null>(null),
        },
      });

      const instance = create<number, typeof DeepPropsModel>(DeepPropsModel);

      expectTypeOf(instance.deep).toEqualTypeOf<
        StoreWritable<{
          level1: {
            level2: {
              level3: {
                item: number;
              };
            };
          };
        } | null>
      >();
    });
  });

  // 4. Default Generic Behavior
  describe('Default Generic Behavior (Safety)', () => {
    describe("Option 1: Default to Generic<'T'> (Recommended)", () => {
      it('should preserve Generic markers when no type is provided', () => {
        const $T = define.type();

        const BoxModel = model({
          api: {
            val: define.store<typeof $T | null>(null),
          },
        });

        // No generic passed to create
        const instance = create(BoxModel);

        // Type should be StoreWritable<Generic<'T'> | null>
        expectTypeOf(instance.val).toEqualTypeOf<StoreWritable<Generic<'T'> | null>>();

        // Runtime: The store exists and works
        expect(is.store(instance.val)).toBe(true);
        expect(instance.val.getState()).toBe(null);
      });

      it('should require explicit type parameter for concrete usage', () => {
        const $T = define.type();

        const BoxModel = model({
          api: {
            val: define.store<typeof $T | null>(null),
          },
        });

        // ✅ With explicit type: works correctly
        interface User {
          id: number;
          name: string;
        }
        const instance = create<User, typeof BoxModel>(BoxModel);

        expectTypeOf(instance.val).toEqualTypeOf<StoreWritable<User | null>>();
        expect(instance.val.getState()).toBe(null);

        const user: User = { id: 1, name: 'Alice' };
        // instance.val.update(user); // Effector stores don't have .update() method
        // Use logic or events to update in real usage
      });
    });

    describe('Deep Nesting with Default', () => {
      it('should preserve Generic markers in nested features', () => {
        const $T = define.type();

        const ChildModel = model({
          api: {
            value: define.store<typeof $T | null>(null),
          },
        });

        const ParentModel = model({
          features: {
            child: ChildModel,
          },
        });

        // No generic passed
        const instance = create(ParentModel);

        // Should preserve Generic<'T'> throughout
        expectTypeOf(instance.child.value).toEqualTypeOf<StoreWritable<Generic<'T'> | null>>();
        expect(is.store(instance.child.value)).toBe(true);
      });
    });

    describe('Effects with Default', () => {
      it('should preserve Generic markers in effects', () => {
        const $T = define.type();

        const ApiModel = model({
          api: {
            fetch: define.effect<typeof $T, (typeof $T)[], Error>(),
          },
        });

        const instance = create(ApiModel);

        // Should preserve Generic<'T'> in effect type parameters
        expectTypeOf(instance.fetch).toEqualTypeOf<Effect<Generic<'T'>, Generic<'T'>[], Error>>();
        expect(is.effect(instance.fetch)).toBe(true);
      });
    });

    describe('Runtime Safety', () => {
      it('should not crash at runtime when Generic markers are preserved', () => {
        const $T = define.type();

        const ComplexModel = model({
          api: {
            val: define.store<typeof $T | null>(null),
            arr: define.store<(typeof $T)[]>([]),
            evt: define.event<typeof $T>(),
            fx: define.effect<typeof $T, typeof $T, Error>(),
          },
        });

        // Create without explicit type - should not crash
        const instance = create(ComplexModel);

        // All units should exist and work at runtime
        expect(is.store(instance.val)).toBe(true);
        expect(is.store(instance.arr)).toBe(true);
        expect(is.event(instance.evt)).toBe(true);
        expect(is.effect(instance.fx)).toBe(true);

        // Runtime operations should work (though TypeScript prevents unsafe operations)
        expect(instance.val.getState()).toBe(null);
        expect(instance.arr.getState()).toEqual([]);
      });
    });

    describe('Type System Behavior', () => {
      it("should prevent unsafe operations on Generic<'T'> types", () => {
        const $T = define.type();

        const BoxModel = model({
          api: {
            val: define.store<typeof $T | null>(null),
          },
        });

        const instance = create(BoxModel);

        // These operations should be type errors (checked via @ts-expect-error below)

        // @ts-expect-error - Cannot assign arbitrary object to Generic<'T'> | null
        const invalid: Generic<'T'> = { some: 'object' };

        const value = instance.val.getState();
        if (value) {
          // @ts-expect-error - Generic<'T'> has no known properties
          value.someProperty;
        }
      });
    });
  });
});
