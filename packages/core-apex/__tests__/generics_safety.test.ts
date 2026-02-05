import { describe, it, expect, expectTypeOf } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { StoreWritable } from 'effector';

const $T = define.type();

// Top-level models ensure stable type inference for GenericKeys detection
const UnsafeModel = model({
  props: {
    val: define.store<typeof $T>(define.type('T')),
  },
});

const SafeModel = model({
  props: {
    val: define.store<typeof $T | null>(null),
  },
});

const ArrayModel = model({
  props: {
    list: define.store<(typeof $T)[]>([]),
    arr: define.store<(typeof $T)[]>([]),
  },
});

const $A = define.type('A');
const $B = define.type('B');
const PairModel = model({
  props: {
    a: define.store<typeof $A>(define.type('A')), // Unsafe
    b: define.store<typeof $B | null>(null), // Safe
  },
});

describe('Generics Safety', () => {
  interface User {
    id: number;
  }
  const user = { id: 1 };

  it('should REQUIRE explicit initial value for unsafe generic default (Legacy Syntax)', () => {
    // @ts-expect-error - Should require overrides because 'val' is unsafe
    create<User, typeof UnsafeModel>(UnsafeModel);

    // @ts-expect-error - Should require 'val'
    create<User, typeof UnsafeModel>(UnsafeModel, {});

    const instance = create<User, typeof UnsafeModel>(UnsafeModel, {
      val: user,
    });

    expect(instance.val.getState()).toEqual(user);
    expectTypeOf(instance.val).toEqualTypeOf<StoreWritable<User>>();
  });

  it('should REQUIRE explicit initial value for unsafe generic default (Modern Syntax)', () => {
    // @ts-expect-error - Should require props with 'val'
    create<User, typeof UnsafeModel>({ model: UnsafeModel });

    // @ts-expect-error - Props missing 'val'
    create<User, typeof UnsafeModel>({ model: UnsafeModel, props: {} });

    const instance = create<User, typeof UnsafeModel>({
      model: UnsafeModel,
      props: { val: user },
    });

    expect(instance.val.getState()).toEqual(user);
  });

  it('should NOT require override for safe default (null)', () => {
    // Should pass without overrides
    const instance = create<User, typeof SafeModel>(SafeModel);
    expect(instance.val.getState()).toBe(null);
  });

  it('should NOT require override for safe default (empty array)', () => {
    const instance = create<User, typeof ArrayModel>(ArrayModel);
    expect(instance.list.getState()).toEqual([]);
    expect(instance.arr.getState()).toEqual([]);
  });

  it('should support mapped types substitution (Multi-Generic) safety', () => {
    interface Gens {
      A: number;
      B: string;
    }

    // @ts-expect-error - 'a' is unsafe
    create<Gens, typeof PairModel>(PairModel);

    // @ts-expect-error - 'a' is required
    create<Gens, typeof PairModel>(PairModel, { b: 'str' });

    // Should pass
    const instance = create<Gens, typeof PairModel>(PairModel, { a: 123 });
    expect(instance.a.getState()).toBe(123);
  });
});
