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

      const userPagination = create<User, typeof PaginationModel>(
        PaginationModel,
      );

      expectTypeOf(userPagination.items).toEqualTypeOf<StoreWritable<User[]>>();
      expectTypeOf(userPagination.total).toEqualTypeOf<StoreWritable<number>>();
      expectTypeOf(userPagination.nextPage).toEqualTypeOf<
        EventCallable<void>
      >();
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
      expectTypeOf(ageField.value).toEqualTypeOf<
        StoreWritable<number | string>
      >();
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

      expectTypeOf(instance.update).toEqualTypeOf<
        EventCallable<Partial<User>>
      >();
    });
  });
});
