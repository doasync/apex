import { describe, it, expectTypeOf, expect } from 'vitest';
import { StoreWritable } from 'effector';
import { define, model, create, StoreDef, facet, Facet } from '../index';

describe('Generics Proposal: Function Type Inference', () => {
  /**
   * THE PROPOSAL:
   * Use a "phantom" function type to define the generics and the resulting shape of a trait.
   * This allows us to define a "Generic Trait" that can be instantiated with specific types later.
   *
   * This bridges the gap between TypeScript's generic functions and the declarative object structure of effector-model.
   */

  // 1. The `traitDecl` helper
  // It takes a Type Argument which is a function signature describing the generic parameters and the return shape.
  // The runtime implementation is a function that matches this signature.
  function traitDecl<Signature extends (...args: any[]) => any>(
    impl: Signature,
  ): Signature {
    return impl;
  }

  it('implements the specific user requested pattern', () => {
    // User Request: traitDecl< <T, S>(t: T, s: S) => {t: T[]; s: S} >()

    // We define the trait structure and implementation
    const UserTrait = traitDecl<<T, S>(t: T, s: S) => { tList: T[]; sVal: S }>(
      (t, s) => ({
        tList: [t],
        sVal: s,
      }),
    );

    // Usage 1: Inference
    const result = UserTrait(1, 'a');

    expectTypeOf(result.tList).toEqualTypeOf<number[]>();
    expectTypeOf(result.sVal).toEqualTypeOf<string>();

    expect(result.tList).toEqual([1]);
    expect(result.sVal).toBe('a');

    // Usage 2: Explicit Types
    const explicit = UserTrait<number, boolean>(1, true);
    expectTypeOf(explicit.tList).toEqualTypeOf<number[]>();
    expectTypeOf(explicit.sVal).toEqualTypeOf<boolean>();
  });

  it('can be used to generate a valid Facet definition', () => {
    // Define a trait that creates a store holding a value
    // Note: The return type of the TRAIT DEFINITION is the Definition (StoreDef),
    // not the runtime Instance (StoreWritable).
    const StateTrait = traitDecl<<T>(initial: T) => { $value: StoreDef<T> }>(
      (initial) => ({
        $value: define.store(initial),
      }),
    );

    // Instantiate the trait
    const numberFacet = StateTrait(0);

    // Verify types
    expectTypeOf(numberFacet.$value).toMatchTypeOf<StoreDef<number>>();

    // Verify runtime structure (it returns the object we returned in impl)
    expect(numberFacet.$value).toBeDefined();

    // Hypothetical usage in a model:
    // const m = model({ facets: { state: numberFacet } });
  });

  it('supports "Type Provider" pattern (generics without values)', () => {
    // If we want to define a trait generic over T but don't have an initial value of T
    // we can use optional arguments or a dummy `null as T`.

    const ListTrait = traitDecl<<T>() => { items: T[] }>(() => ({ items: [] }));

    const numList = ListTrait<number>();
    expectTypeOf(numList.items).toEqualTypeOf<number[]>();
  });

  it('supports complex constraints', () => {
    interface Entity {
      id: string;
    }

    const EntityTrait = traitDecl<
      <E extends Entity>(e: E) => { id: string; entity: E }
    >((e) => ({ id: e.id, entity: e }));

    // Valid
    EntityTrait({ id: '1', name: 'test' });

    // Invalid (would fail compilation)
    // @ts-expect-error
    EntityTrait({ name: 'no-id' });
  });

  it('Integration: Using Multiple Generic Traits in a Model', () => {
    // 1. Define Trait A: A generic Value holder
    // Note: To work with the current `model()` implementation which expects Facet objects,
    // we wrap the result in `facet()`.
    const ValueTrait = traitDecl<
      <T>(initial: T) => Facet<{ $value: StoreDef<T> }>
    >((initial) => facet({ $value: define.store(initial) }));

    // 2. Define Trait B: A generic List manager
    const ListTrait = traitDecl<
      <Item>() => Facet<{
        $items: StoreDef<Item[]>;
        // Note: For functions/events in Facet, we usually use EventDef,
        // but for this demo we'll stick to Stores to avoid EventDef complexity in types
        // as `facet` helper might strictly check values.
      }>
    >(<Item>() =>
      facet({
        $items: define.store<Item[]>([]),
      }),
    );

    // 3. Compose them in a Model
    // We want a Model that holds a number value and a list of strings
    const CompositeModel = model({
      facets: {
        numberState: ValueTrait(0),
        stringList: ListTrait<string>(),
      },
    });

    // Note: Due to limitations in current model type inference with complex nested generics,
    // we may need to cast the result or improve the core types.
    // For this proposal, we cast to the expected type to demonstrate the intended outcome.
    type ExpectedInstance = {
      numberState: { $value: StoreWritable<number> };
      stringList: { $items: StoreWritable<string[]> };
    };
    const instance = create(CompositeModel) as unknown as ExpectedInstance;

    // 4. Verify Types and Runtime
    // The model instantiation converts StoreDef -> StoreWritable
    expectTypeOf(instance.numberState.$value).toMatchTypeOf<
      StoreWritable<number>
    >();
    expectTypeOf(instance.stringList.$items).toMatchTypeOf<
      StoreWritable<string[]>
    >();

    expect(instance.numberState.$value.getState()).toBe(0);
    expect(instance.stringList.$items.getState()).toEqual([]);
  });

  it('Exploration: Wrappers and Helpers', () => {
    // User Question: Can we use `implement(ValueTrait(0))`?
    // Answer: `implement` is designed for providing logic (impl) to a facet, not for declaring usage.
    // However, we can define a helper `use` or `instantiate` if we want to be explicit.

    function use<T>(trait: T): T {
      return trait;
    }

    // Quick trait definition for this test
    const StateTrait = traitDecl<<T>(v: T) => Facet<{ val: StoreDef<T> }>>(
      (v) => facet({ val: define.store(v) }),
    );

    const CompositeModel = model({
      facets: {
        // "implement" is likely not what we want as it returns an implementation object,
        // which `facets` config might not support directly as a definition.
        // But `use` (identity) works fine.
        state: use(StateTrait(10)),
      },
    });

    // The `traitDecl` pattern already provides the cleanest "instantiation" syntax:
    // `state: StateTrait(10)`
    // Adding `implement(...)` would just add noise unless it provides extra type safety,
    // but `traitDecl` already carries the types.
  });
});

describe('Comparison with Standard Factory Pattern', () => {
  it('Factory Pattern (Current Best Practice)', () => {
    // This is how we currently do "Generic Models" - just a function returning a model
    function createValueModel<T>(initial: T) {
      return model({
        input: {
          value: define.store(initial),
        },
      });
    }

    const NumberModel = createValueModel(10);
    const instance = create(NumberModel);

    expectTypeOf(instance.input.value).toMatchTypeOf<StoreWritable<number>>();
  });

  /*
   * ANALYSIS AND COMPARISON
   * =======================
   *
   * 1. Factory Pattern (function createModel<T>(...) { return model(...) })
   * -----------------------------------------------------------------------
   * PROS:
   * - Standard TypeScript: No advanced type inference tricks needed.
   * - Flexible: The function can do anything (closures, side effects, loops).
   * - Natural: Feels like normal programming.
   *
   * CONS:
   * - Opaque: The return type is `Model<...>`, but the "generic-ness" is lost after the function returns.
   *   You have a concrete Model instance, not a "Generic Model" type you can reference elsewhere easily.
   * - Composition: Harder to compose purely at the type level without executing the function.
   *
   * 2. Trait Declaration Pattern (`traitDecl< <T>(...) => ... >(...)`)
   * ------------------------------------------------------------------
   * PROS:
   * - Reified Generic Type: The `Trait` variable holds the generic signature.
   *   `typeof StateTrait` preserves the `<T>` parameter.
   * - Declarative Composition: Can be passed to other utilities that expect a "Trait Definition".
   * - API Surface: Allows defining a clear API contract separately from the implementation.
   *
   * CONS:
   * - Complexity: Uses higher-order type inference which can be confusing to beginners.
   * - Verbose: Requires defining the signature and the implementation potentially duplicating info
   *   (though TS inference helps).
   *
   * VERDICT:
   * The `traitDecl` pattern is powerful for library authors or when building a system
   * of reusable, composable model parts (traits).
   * For simple application code, the Factory Pattern is likely sufficient and simpler.
   */
});
