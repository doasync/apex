import { expectType, expectError } from 'tsd';
import { model } from '../src/model';
import { define } from '../src/definitions';
import { create } from '../src/factory';

// ============================================================================
// 1. ATOMIC / LEAF PRESERVATION (The "Mangled Method" Fix)
// ============================================================================

{
  const $T = define.type();

  const DateModel = model({
    props: {
      date: define.store<Date>(new Date()),
      // Making it explicitly safe to avoid "Required Initials" overload error,
      // or providing initial in create. Here we make it safe.
      genericDate: define.store<typeof $T | Date>(new Date()),
    },
  });

  const instance = create<Date, typeof DateModel>(DateModel);

  // Must remain a Date, not { toString: () => string }
  expectType<Date>(instance.date.getState());
  expectType<Date>(instance.genericDate.getState());

  // Must preserve methods
  instance.date.getState().toISOString();
  instance.genericDate.getState().toISOString();
}

// ============================================================================
// 2. INTERSECTION DE-CONSTRUCTION (The "Collapse" Fix)
// ============================================================================

{
  const $T = define.type();

  interface User {
    id: number;
  }
  interface Metadata {
    meta: string;
  }

  const IntersectionModel = model({
    props: {
      // Intersection: User & Metadata
      // Providing override in create to satisfy overload if strict
      item: define.store<typeof $T & Metadata>({} as any),
      itemRev: define.store<Metadata & typeof $T>({} as any),
    },
  });

  // Providing explicit overrides for required generics
  const instance = create<User, typeof IntersectionModel>(IntersectionModel, {
    item: { id: 1, meta: 'a' } as any,
    itemRev: { id: 1, meta: 'b' } as any,
  });

  // Verify generic substitution
  expectType<User & Metadata>(instance.item.getState());
  expectType<User & Metadata>(instance.itemRev.getState());

  // Check property access
  const val = instance.item.getState();
  expectType<number>(val.id);
  expectType<string>(val.meta);
}

// ============================================================================
// 3. CONTAINER HANDLING (Map/Set)
// ============================================================================

{
  const $T = define.type();
  const $K = define.type('K');

  const ContainerModel = model({
    props: {
      userMap: define.store<Map<string, typeof $T>>(new Map()),
      userSet: define.store<Set<typeof $T>>(new Set()),
      promise: define.store<Promise<typeof $T>>(Promise.resolve({} as any)),
    },
  });

  interface User {
    id: number;
  }

  const instance = create<User, typeof ContainerModel>(ContainerModel);

  expectType<Map<string, User>>(instance.userMap.getState());
  expectType<Set<User>>(instance.userSet.getState());
  expectType<Promise<User>>(instance.promise.getState());

  // Method checks
  instance.userMap.getState().set('1', { id: 1 });
  instance.userSet.getState().add({ id: 1 });
}

// ============================================================================
// 4. MODIFIER PRESERVATION
// ============================================================================

{
  const $T = define.type();

  const ModifierModel = model({
    props: {
      data: define.store<typeof $T>({} as any),
    },
  });

  interface ReadonlyUser {
    readonly id: number;
    optional?: string;
  }

  // Provide override to satisfy strict generic requirements
  const instance = create<ReadonlyUser, typeof ModifierModel>(ModifierModel, {
    data: {} as any,
  });
  const state = instance.data.getState();

  // Readonly Check
  // @ts-expect-error - Testing readonly constraint
  state.id = 123;

  // Optional Check
  expectType<string | undefined>(state.optional);
}
