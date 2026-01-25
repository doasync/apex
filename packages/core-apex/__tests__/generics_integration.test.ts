
import { describe, it, expect } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { is, Store } from 'effector';

describe('Generics Integration in Core-Apex', () => {
  it('should resolve generic store type', () => {
    const $T = define.type(); 

    const BoxModel = model({
      props: {
        value: define.store<typeof $T | number>(0), // Changed from null to 0 to test undefined issue
      },
    });

    interface User {
      id: number;
      name: string;
    }

    const instance = create<User, typeof BoxModel>(BoxModel);

    expect(is.store(instance.value)).toBe(true);
    expect(instance.value.getState()).toBe(0);
  });

  it('should resolve nested generics in lists', () => {
    const $T = define.type();

    const ListModel = model({
      props: {
        items: define.store<typeof $T[]>([]),
      },
    });

    interface Todo {
      task: string;
    }

    const instance = create<Todo, typeof ListModel>(ListModel);
    
    expect(is.store(instance.items)).toBe(true);
    expect(instance.items.getState()).toEqual([]);
  });
});
