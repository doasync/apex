
import { describe, it, expect } from 'vitest';

// --- Infrastructure ---

declare const T_MARKER: unique symbol;
export type Generic<ID extends string = "T"> = { [T_MARKER]: ID };

export interface DefStore<T> {
  kind: 'store';
  default: T;
}

export interface DefEvent<T> {
  kind: 'event';
  payload?: T;
}

export const define = {
  type: <ID extends string = "T">(): Generic<ID> => ({}) as any,
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
};

// Recursive Resolver
// Replaces Generic<ID> with RealType if found
export type DeepResolve<T, RealType, ID extends string = "T"> = 
  T extends Generic<ID>
    ? RealType
    : T extends Array<infer U>
      ? Array<DeepResolve<U, RealType, ID>>
      : T extends object
        ? { [K in keyof T]: DeepResolve<T[K], RealType, ID> }
        : T;

// Shape of the Instance created by `create`
// Mapping from Definition Types (DefStore, DefEvent) to runtime objects
// This applies DeepResolve first to the Props, then maps to Runtime Types
type MapToRuntime<P> = {
  [K in keyof P]: P[K] extends DefStore<infer V>
    ? { $value: V } // Simplified Store runtime shape
    : P[K] extends DefEvent<infer V>
      ? { fire: (payload: V) => void } // Simplified Event runtime shape
      : P[K] // Pass through if unknown
};

// The create function
// Takes a ModelConfig (simplified for POC) and a Type Parameter
export function create<RealType, Props>(
  modelConfig: { props: Props }
): MapToRuntime<DeepResolve<Props, RealType>> {
  const result: any = {};
  
  // Very naive runtime implementation just to prove it doesn't crash
  for (const key in modelConfig.props) {
    const prop = modelConfig.props[key] as any;
    if (prop.kind === 'store') {
      result[key] = { $value: prop.default };
    } else if (prop.kind === 'event') {
      result[key] = { fire: () => console.log('event fired') };
    }
  }

  return result;
}

// Wrapper for defining model (simplified)
export function model<P>(config: { props: P; impl?: (p: P) => void }) {
  return config;
}

// --- Tests ---

describe('Generic Tag System POC', () => {
  it('should resolve Generic types in create()', () => {
    // 1. Define the Tag
    const $T = define.type();

    // 2. Define the Model Template
    const EntityModel = model({
      props: {
        $data: define.store<typeof $T | null>(null),
        $isLoading: define.store(false),
        updateReceived: define.event<Partial<typeof $T>>(),
        list: define.store<typeof $T[]>([])
      }
    });

    // 3. User Types
    interface UserProfile {
      id: string;
      name: string;
      age: number;
    }

    // 4. Instantiate with concrete type
    const userEntity = create<UserProfile, typeof EntityModel.props>(EntityModel);

    // 5. Verify Types (Compile-time check mostly, but we can check runtime shape)
    
    // Type Check (Mental or via comments):
    // userEntity.$data.$value should be UserProfile | null
    // userEntity.updateReceived.fire expects Partial<UserProfile>
    // userEntity.list.$value should be UserProfile[]

    expect(userEntity.$data).toHaveProperty('$value');
    expect(userEntity.$isLoading).toHaveProperty('$value');
    
    // Check runtime behavior exists (mock)
    expect(userEntity.$data.$value).toBe(null);
    expect(userEntity.$isLoading.$value).toBe(false);

    // To verify TypeScript behavior effectively here we need to rely on the fact 
    // that if this file compiles, the types are valid structure-wise.
    // Ideally we would have strict type tests (expectType<...>) but basic compilation is a start.
    
    // Let's assert that DeepResolve logic works at runtime if we were to expose it,
    // but here we just checking the end result of `create` function runtime.
  });

  it('should handle nested generics (DeepResolve)', () => {
    const $T = define.type();

    const ContainerModel = model({
        props: {
            container: define.store<{ item: typeof $T } | null>(null)
        }
    });

    interface Item { id: number }
    const container = create<Item, typeof ContainerModel.props>(ContainerModel);
    
    // container.container.$value.item should be Item
    expect(container.container.$value).toBe(null);
  });
});
