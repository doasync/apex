import { describe, it, expect, expectTypeOf } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { is, Store, StoreWritable, EventCallable, Effect } from 'effector';

describe('Generics Integration in Core-Apex', () => {
  interface User {
    id: number;
    name: string;
  }

  it('should resolve generic store type with strict check', () => {
    const $T = define.type();

    const BoxModel = model({
      props: {
        value: define.store<typeof $T | number>(0),
      },
    });

    const instance = create<User, typeof BoxModel>(BoxModel);

    expect(is.store(instance.value)).toBe(true);
    expectTypeOf(instance.value).toEqualTypeOf<StoreWritable<User | number>>();
  });

  it('should resolve nested generics in lists', () => {
    const $T = define.type();

    const ListModel = model({
      props: {
        items: define.store<(typeof $T)[]>([]),
      },
    });

    interface Todo {
      task: string;
    }

    const instance = create<Todo, typeof ListModel>(ListModel);

    expect(is.store(instance.items)).toBe(true);
    expectTypeOf(instance.items).toEqualTypeOf<StoreWritable<Todo[]>>();
  });

  describe('Real-world Examples', () => {
    it('Pagination Model', () => {
      const $T = define.type();

      const PaginationModel = model({
        props: {
          items: define.store<(typeof $T)[]>([]),
          total: define.store(0),
          currentPage: define.store(1),
          pageSize: define.store(10),
          nextPage: define.event<void>(),
        },
      });

      const userPagination = create<User, typeof PaginationModel>(PaginationModel);

      expectTypeOf(userPagination.items).toEqualTypeOf<StoreWritable<User[]>>();
      expectTypeOf(userPagination.total).toEqualTypeOf<StoreWritable<number>>();

      // Strict functional check logic:
      expectTypeOf(userPagination.nextPage).toBeCallableWith(); // accepts void/no-args
      expectTypeOf(userPagination.nextPage).returns.toEqualTypeOf<void>();
      expectTypeOf(userPagination.nextPage).toEqualTypeOf<EventCallable<void>>();
      expectTypeOf(userPagination.nextPage).toHaveProperty('watch'); // Ensures it's an Effector Event
    });

    it('Form Field Model', () => {
      const $V = define.type();

      const FieldModel = model({
        props: {
          value: define.store<typeof $V | string>(''),
          error: define.store<string | null>(''),
          isDirty: define.store(false),
          onChange: define.event<typeof $V>(),
          reset: define.event(),
        },
      });

      const nameField = create<string, typeof FieldModel>(FieldModel);

      expectTypeOf(nameField.value).toEqualTypeOf<StoreWritable<string>>();
      expectTypeOf(nameField.onChange).toEqualTypeOf<EventCallable<string>>();

      const ageField = create<number, typeof FieldModel>(FieldModel);
      expectTypeOf(ageField.value).toEqualTypeOf<StoreWritable<number | string>>();
    });
  });

  describe('Complex Type Transformations', () => {
    it('should handle Partial<T> in events', () => {
      const $T = define.type();

      const UpdateModel = model({
        props: {
          update: define.event<Partial<typeof $T>>(),
        },
      });

      const instance = create<User, typeof UpdateModel>(UpdateModel);

      // @ts-expect-error - Known Limitation: Partial<Generic<T>> destroys generic marker structure
      expectTypeOf(instance.update).toEqualTypeOf<EventCallable<Partial<User>>>();
    });

    it('should handle Multi-Generic (Map-based substitution)', () => {
      const $A = define.type('A');
      const $B = define.type('B');

      const PairModel = model({
        props: {
          first: define.store<typeof $A | null>(null),
          second: define.store<typeof $B | null>(null),
          swap: define.event<{ a: typeof $A; b: typeof $B }>(),
        },
      });

      interface TypeArgs {
        A: number;
        B: string;
      }

      const instance = create<TypeArgs, typeof PairModel>(PairModel);

      expectTypeOf(instance.first).toEqualTypeOf<StoreWritable<number | null>>();
      expectTypeOf(instance.second).toEqualTypeOf<StoreWritable<string | null>>();
      expectTypeOf(instance.swap).toEqualTypeOf<EventCallable<{ a: number; b: string }>>();
    });
  });
});
