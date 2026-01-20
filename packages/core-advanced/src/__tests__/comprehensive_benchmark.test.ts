import { model, define, create } from '../index';
import { describe, it } from 'vitest';
import { createStore } from 'effector';

const g =
  typeof globalThis !== 'undefined'
    ? globalThis
    : ((typeof global !== 'undefined'
        ? global
        : typeof window !== 'undefined'
          ? window
          : self) as unknown as Record<string, unknown>);

describe('Comprehensive Performance Benchmark', () => {
  const SIZES = [10, 100, 1000];
  const DEPTHS = [1, 5, 10, 20];

  describe('1. Model Definition (model()) - Complexity: O(N)', () => {
    it('should measure definition time scaling', () => {
      console.log('\n--- Model Definition Scaling ---');
      for (const size of SIZES) {
        const input: Record<string, unknown> = {};
        for (let i = 0; i < size; i++) {
          input[`field${i}`] = define.store(0);
        }

        const start = performance.now();
        model({ input });
        const end = performance.now();
        console.log(
          `Size ${size.toString().padStart(5)}: ${(end - start).toFixed(4)}ms`,
        );
      }
    });
  });

  describe('2. Model Instantiation (create()) - Complexity: O(N)', () => {
    it('should measure instantiation time scaling', () => {
      console.log('\n--- Model Instantiation Scaling ---');
      for (const size of SIZES) {
        const input: Record<string, unknown> = {};
        for (let i = 0; i < size; i++) {
          input[`field${i}`] = define.store(0);
        }
        const m = model({ input });

        const start = performance.now();
        create(m);
        const end = performance.now();
        console.log(
          `Size ${size.toString().padStart(5)}: ${(end - start).toFixed(4)}ms`,
        );
      }
    });
  });

  describe('3. Property Access Complexity', () => {
    it('should verify O(1) shallow access and O(Depth) deep access', () => {
      console.log('\n--- Property Access Complexity ---');

      // Shallow model for O(1)
      const shallowModel = model({ input: { value: define.store(0) } });
      const shallowInstance = create(shallowModel) as any;

      const ITERATIONS = 1_000_000;
      let dummy = 0;

      const startShallow = performance.now();
      for (let i = 0; i < ITERATIONS; i++) {
        dummy += shallowInstance.value.getState();
      }
      const endShallow = performance.now();
      console.log(
        `Shallow O(1) Access (${ITERATIONS.toLocaleString()} iter): ${(endShallow - startShallow).toFixed(2)}ms`,
      );

      // Deep models for O(Depth)
      const DEEP_ITERATIONS = 100_000;
      for (const depth of DEPTHS) {
        let currentModel = model({ input: { value: define.store(0) } });
        for (let i = 0; i < depth; i++) {
          currentModel = model({ facets: { next: currentModel } }) as any;
        }
        const instance = create(currentModel) as any;

        // Deep access path construction
        const getDeep = (inst: any, d: number): any => {
          let curr = inst;
          for (let i = 0; i < d; i++) {
            curr = curr.next;
          }
          return curr.value;
        };

        // Warmup & Cache accessor
        const targetStore = getDeep(instance, depth);
        dummy += targetStore.getState();

        const startDeep = performance.now();
        for (let i = 0; i < DEEP_ITERATIONS; i++) {
          let curr = instance;
          for (let i = 0; i < depth; i++) {
            curr = curr.next;
          }
          dummy += curr.value.getState();
        }
        const endDeep = performance.now();
        console.log(
          `Depth ${depth.toString().padStart(2)} Access (${DEEP_ITERATIONS.toLocaleString()} iter): ${(endDeep - startDeep).toFixed(2)}ms`,
        );
      }
    });
  });

  describe('4. Variant Switching Complexity', () => {
    it('should measure variant switch overhead', () => {
      console.log('\n--- Variant Switching Complexity ---');
      const VAR_COUNTS = [2, 10, 50];

      for (const count of VAR_COUNTS) {
        const cases: Record<string, unknown> = {};
        for (let i = 0; i < count; i++) {
          cases[`v${i}`] = (v: string) => v === `v${i}`;
        }

        const $switcher = createStore('v0');
        const m = model({
          variant: {
            source: () => $switcher,
            cases: cases as any,
          },
          impl: Object.fromEntries(
            Array.from({ length: count }, (_, i) => [
              `v${i}`,
              () => ({ val: define.store(i) }),
            ]),
          ) as any,
        });

        const instance = create(m) as any;

        const start = performance.now();
        const SWITCH_ITERS = 1000;
        for (let i = 0; i < SWITCH_ITERS; i++) {
          // @ts-ignore
          $switcher.setState(`v${i % count}`);
        }
        const end = performance.now();
        console.log(
          `Variants ${count.toString().padStart(2)} (${SWITCH_ITERS} switches): ${(end - start).toFixed(4)}ms`,
        );
      }
    });
  });

  describe('5. Memory Footprint - Complexity: O(N)', () => {
    it('should measure memory growth per instance', () => {
      console.log('\n--- Memory Footprint (Approximate) ---');
      const MEM_INSTANCE_COUNT = 100;

      for (const size of SIZES) {
        const input: Record<string, unknown> = {};
        for (let i = 0; i < size; i++) {
          input[`field${i}`] = define.store(0);
        }
        const m = model({ input });

        // Force GC if possible (requires --expose-gc)
        if (typeof g.gc === 'function') (g.gc as () => void)();
        const startMem = process.memoryUsage().heapUsed;

        const instances = [];
        for (let i = 0; i < MEM_INSTANCE_COUNT; i++) {
          instances.push(create(m));
        }

        const endMem = process.memoryUsage().heapUsed;
        const perInstance = (endMem - startMem) / MEM_INSTANCE_COUNT;
        console.log(
          `Size ${size.toString().padStart(5)} (${MEM_INSTANCE_COUNT} inst): ${(perInstance / 1024).toFixed(2)}KB per instance`,
        );

        // Cleanup to avoid OOM in test runner
        instances.forEach((i: any) => i.destroy && i.destroy());
        instances.length = 0;
      }
    }, 30000);
  });
});
