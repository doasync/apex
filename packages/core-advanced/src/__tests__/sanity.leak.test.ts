import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent } from 'effector';
import { model, define, create, keyval, createCursor, ref } from '../index';

describe('Memory Leak Suite', () => {
  describe('1. Dynamic Model Creation (Simulating React Components)', () => {
    it('should clean up subscriptions when instance is destroyed', () => {
      const spy = vi.fn();
      const trigger = createEvent<number>();
      const $external = createStore(0).on(trigger, (_, v) => v);

      const TestModel = model({
        variant: {
          source: () =>
            $external.map((x) => {
              spy(x);
              return x;
            }),
          cases: {
            active: () => true,
          },
        },
      });

      const instance = create(TestModel);

      expect(spy).toHaveBeenCalled();
      const callsAfterCreate = spy.mock.calls.length;

      trigger(1);
      expect(spy).toHaveBeenCalledTimes(callsAfterCreate + 1);

      instance.destroy();

      trigger(2);
      expect(spy).toHaveBeenCalledTimes(callsAfterCreate + 1);
    });
  });

  describe('2. Recursive Models', () => {
    it('should clean up recursive children when root is destroyed', () => {
      const spy = vi.fn();
      const trigger = createEvent<number>();
      const $external = createStore(0).on(trigger, (_, v) => v);

      const FolderModel = model({
        input: {
          children: define.array(ref.self),
        },
        variant: {
          source: () =>
            $external.map((x) => {
              spy(x);
              return x;
            }),
          cases: {
            active: () => true,
          },
        },
      });

      // Create Root -> Child1 -> Child2
      // We must manually create instances because define.array(ref.self) does not auto-instantiate config objects.
      const child2 = create(FolderModel, { input: { children: [] } });
      const child1 = create(FolderModel, { input: { children: [child2] } });
      const root = create(FolderModel, {
        input: {
          children: [child1],
        },
      });

      // Root (1) + Child1 (1) + Child2 (1) = 3 instances.
      // watch is called immediately upon creation.
      // So 3 calls initially.
      expect(spy).toHaveBeenCalledTimes(3);
      const initialCalls = spy.mock.calls.length;

      trigger(1);
      // Each of the 3 instances has a watcher.
      expect(spy).toHaveBeenCalledTimes(initialCalls + 3);

      root.destroy();

      trigger(2);
      // Should be no new calls
      expect(spy).toHaveBeenCalledTimes(initialCalls + 3);
    });
  });

  describe('3. Keyval/List Management', () => {
    it('should clean up removed items from keyval', () => {
      const spy = vi.fn();
      const trigger = createEvent<number>();
      const $external = createStore(0).on(trigger, (_, v) => v);

      const ItemModel = model({
        fn: () => {
          $external.watch(spy);
          return {};
        },
      });

      const listInstance = keyval({ model: ItemModel });

      // Add item
      const item = listInstance.add({
        id: '1',
        input: {},
      });

      expect(spy).toHaveBeenCalledTimes(1);
      const callsAfterAdd = spy.mock.calls.length;

      trigger(1);
      expect(spy).toHaveBeenCalledTimes(callsAfterAdd + 1);

      // Remove item
      listInstance.remove('1');

      trigger(2);
      // Should not increase
      expect(spy).toHaveBeenCalledTimes(callsAfterAdd + 1);

      // Cleanup list (although we removed the only item, good practice)
      // keyval does not have a destroy method itself, it's a manager.
      // But we can reset it.
      listInstance.reset();
    });
  });

  describe('4. Cursors', () => {
    it('should not leak subscriptions when parent list items are removed', () => {
      // Since createCursor creates derived stores from list.$items and list.$state,
      // we need to verify that using a cursor doesn't prevent cleanup or cause leaks.

      const spy = vi.fn();
      const trigger = createEvent<number>();
      const $external = createStore(0).on(trigger, (_, v) => v);

      const ItemModel = model({
        input: {
          val: define.store(0),
        },
        fn: () => {
          // Internal subscription
          $external.watch(spy);
          return {};
        },
      });

      const listInstance = keyval({ model: ItemModel });
      const cursor = createCursor(listInstance);

      // Subscribe to cursor to make it active
      const cursorSpy = vi.fn();
      const unwatchCursor = cursor.$items.watch(cursorSpy);

      // Add item
      listInstance.add({ id: '1', input: { val: 1 } });

      expect(spy).toHaveBeenCalledTimes(1);
      const callsInitial = spy.mock.calls.length;

      trigger(1);
      expect(spy).toHaveBeenCalledTimes(callsInitial + 1);

      // Remove item via list
      listInstance.remove('1');

      trigger(2);
      // Item should be destroyed, so spy should not trigger
      expect(spy).toHaveBeenCalledTimes(callsInitial + 1);

      // Verify cursor updated
      expect(cursorSpy).toHaveBeenCalled(); // Should have updated when item removed

      unwatchCursor();
    });

    it('should not leak cursor derived stores when list is reset', () => {
      // Testing if cursor itself leaks?
      // If we create a cursor and discard it, do we leak?
      // Since cursor attaches to list stores, if we don't unwatch cursor, it might keep list stores active (which is fine).
      // But if we destroy list (reset), cursor should handle it.

      const listInstance = keyval({ model: model({}) });
      const cursor = createCursor(listInstance);

      const spy = vi.fn();
      cursor.$items.watch(spy);

      listInstance.add({ id: '1', input: {} });
      expect(spy).toHaveBeenCalled();

      listInstance.reset();
      // Cursor should update to empty
      expect(spy).toHaveBeenCalled();
      const lastCall = spy.mock.calls[spy.mock.calls.length - 1][0];
      expect(lastCall).toEqual([]);
    });
  });
});
