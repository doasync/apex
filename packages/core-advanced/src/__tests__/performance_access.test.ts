import { model, define, create } from '../index';
import { is } from 'effector';
import { describe, it, expect } from 'vitest';

describe('Performance Architecture Verification', () => {
  it('should be backed by a fixed-size array (Harvard Architecture)', () => {
    const UserModel = model({
      input: {
        id: define.store(''),
        name: define.store(''),
      },
      facets: {
        settings: {
          theme: define.store('light'),
          notifications: define.store(true),
        },
      },
    });

    const instance = create(UserModel, {
      input: { id: '123', name: 'Alice' },
    });

    // Verify instance is an object with a memory property
    // We cast to any to access internal 'memory' property which is public on the generated class but not in the type definition
    const internalInstance = instance as any;

    expect(Array.isArray(internalInstance.memory)).toBe(true);

    // Schema has 2 fields (id, name) -> offsets 0, 1
    // Facet 'settings' has 2 fields (theme, notifications) -> offsets 2, 3
    // Total size should be 4
    expect(internalInstance.memory.length).toBe(4);

    // Verify values in memory
    const idStore = internalInstance.memory[0];
    const nameStore = internalInstance.memory[1];
    const themeStore = internalInstance.memory[2];
    const notifStore = internalInstance.memory[3];

    expect(is.store(idStore)).toBe(true);
    expect(idStore.getState()).toBe('123');

    expect(is.store(nameStore)).toBe(true);
    expect(nameStore.getState()).toBe('Alice');

    expect(is.store(themeStore)).toBe(true);
    expect(themeStore.getState()).toBe('light'); // Default

    expect(is.store(notifStore)).toBe(true);
  });

  it('should use O(1) array access for properties', () => {
    const PointModel = model({
      input: {
        x: define.store(0),
        y: define.store(0),
        z: define.store(0),
      },
    });

    const point = create(PointModel, { input: { x: 10, y: 20, z: 30 } });
    const internal = point as any;

    // Verify offsets
    // x -> 0
    // y -> 1
    // z -> 2

    expect(internal.memory[0].getState()).toBe(10);
    expect(internal.memory[1].getState()).toBe(20);
    expect(internal.memory[2].getState()).toBe(30);

    // Verify getter works
    expect(point.input.x.getState()).toBe(10);
    expect(point.input.y.getState()).toBe(20);
    expect(point.input.z.getState()).toBe(30);

    // Verify that modifying memory updates getter result (proving the getter reads from memory)
    // We can't easily replace the store in memory because it's initialized, but we can verify identity
    expect(point.input.x).toBe(internal.memory[0]);
  });

  it('should verify linear memory layout for nested facets', () => {
    const Level2 = model({ input: { c: define.store(3) } });
    const Level1 = model({
      input: { b: define.store(2) },
      facets: { level2: Level2 },
    });

    const DeepModel = model({
      input: { a: define.store(1) },
      facets: {
        level1: Level1,
      },
    });

    const instance = create(DeepModel);
    const internal = instance as any;

    // a -> 0
    // level1.b -> 1
    // level1.level2.c -> 2
    expect(internal.memory.length).toBe(3);

    expect(internal.memory[0].getState()).toBe(1);
    expect(internal.memory[1].getState()).toBe(2);
    expect(internal.memory[2].getState()).toBe(3);
  });
});
