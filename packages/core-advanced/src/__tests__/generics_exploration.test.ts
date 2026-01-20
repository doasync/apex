import { model, define, create } from '../index';
import { describe, it, expectTypeOf, expect } from 'vitest';
import { Model } from '../model';

describe('Generics Exploration', () => {
  it('Variant 1: Generic Value Model', () => {
    // A factory function that creates a model for a specific type T
    function createValueModel<T>(initial: T) {
      return model({
        input: {
          value: define.store(initial),
        },
      });
    }

    const NumberModel = createValueModel(10);
    const StringModel = createValueModel('hello');

    const numInstance = create(NumberModel);
    const strInstance = create(StringModel);

    // Type Inference Check
    expectTypeOf(numInstance.input.value).toMatchTypeOf<
      import('effector').StoreWritable<number>
    >();
    expectTypeOf(strInstance.input.value).toMatchTypeOf<
      import('effector').StoreWritable<string>
    >();

    expect(numInstance.input.value.getState()).toBe(10);
    expect(strInstance.input.value.getState()).toBe('hello');
  });

  it('Variant 2: Higher Order Model (Generic Facet)', () => {
    // A factory that takes another Model and wraps it
    function createContainerModel<M extends Model<any, any, any>>(
      childModel: M,
    ) {
      return model({
        facets: {
          content: childModel,
        },
      });
    }

    const InnerModel = model({
      input: { count: define.store(0) },
    });

    const ContainerModel = createContainerModel(InnerModel);
    const instance = create(ContainerModel) as any; // Cast to any if types have issues with Model-as-Facet

    // Accessing nested content
    // instance.content.input.count
    // Note: With strict types, 'content' might need to be cast or inferred correctly.
    // If createContainerModel returns Model<..., { content: M }, ...> it should work.

    // Let's check runtime behavior
    // Note: The raw Accessor class does not have the 'input' alias property that 'create()' adds to the root instance.
    // Fields defined in 'input' are available directly on the model accessor.
    expect(instance.content.count.getState()).toBe(0);

    // Check if we can nest deeply
    const DoubleContainer = createContainerModel(ContainerModel);
    const deepInstance = create(DoubleContainer) as any;
    expect(deepInstance.content.content.count.getState()).toBe(0);
  });

  it('Variant 3: Generic Tuple/Pair', () => {
    function createPairModel<T>(initial: T) {
      return model({
        input: {
          first: define.store(initial),
          second: define.store(initial),
        },
        fn: ({ first, second }) => {
          return {
            swap: () => {
              const a = first.getState();
              const b = second.getState();
              // Would dispatch event here
              // updateFirst(b);
              // updateSecond(a);
            },
          };
        },
      });
    }

    const Pair = createPairModel(1);
    const instance = create(Pair);

    expect(instance.input.first.getState()).toBe(1);
    expect(instance.input.second.getState()).toBe(1);
  });

  it('Variant 4: Generic List (Fixed Size)', () => {
    // Create a fixed size list of N items of type T
    // This requires dynamic key generation which 'model' supports via object spread

    function createFixedListModel<T>(initial: T, size: number) {
      const inputs: Record<string, any> = {};
      for (let i = 0; i < size; i++) {
        inputs[`item${i}`] = define.store(initial);
      }

      return model({
        input: inputs,
      });
    }

    const Vector3 = createFixedListModel(0, 3);
    const vec = create(Vector3) as any;

    expect(vec.input.item0.getState()).toBe(0);
    expect(vec.input.item1.getState()).toBe(0);
    expect(vec.input.item2.getState()).toBe(0);
    expect(vec.input.item3).toBeUndefined();
  });
});
