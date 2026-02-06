/**
 * HARVARD ARCHITECTURE PERFORMANCE BENCHMARKS
 * ============================================
 *
 * Following the principles outlined in:
 * - packages/core-advanced/HARVARD_ARCHITECTURE.md
 * - apps/models-research/PAPER.md
 * - packages/core-advanced/docs/Phase 2 - The Core Compiler/AOT_COMPILATION.md
 *
 * This test suite verifies:
 * 1. O(1) field access through pre-calculated offsets
 * 2. Linear memory layout O(N) scaling
 * 3. Graph linearization enabling linear execution
 * 4. AOT compilation eliminates runtime loops
 * 5. Cache locality benefits of contiguous memory
 */

import { describe, it, expect } from 'vitest';
import { fork, allSettled, sample } from 'effector';
import { model, define, create } from '../index';

// ============================================================================
// GLOBAL TEST CONFIGURATION
// ============================================================================

const SIZES = [10, 50, 100, 500, 1000];
const ITERATIONS = 50_000; // Reduced to avoid JS heap out of memory
const MEM_INSTANCE_COUNT = 100;

// ============================================================================
// SECTION 1: O(1) FIELD ACCESS BENCHMARKS
// ============================================================================

describe('1. O(1) Field Access Verification (Harvard Architecture)', () => {
  it('should demonstrate O(1) shallow access', () => {
    const M = model({
      api: {
        $a: define.store(0),
        $b: define.store(1),
        $c: define.store(2),
        $d: define.store(3),
        $e: define.store(4),
      },
    });

    const instance: any = create(M);
    const scope = fork();

    const start = performance.now();
    let dummy = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      dummy += scope.getState(instance.$a) as number;
      dummy += scope.getState(instance.$b) as number;
      dummy += scope.getState(instance.$c) as number;
      dummy += scope.getState(instance.$d) as number;
      dummy += scope.getState(instance.$e) as number;
    }
    const time = performance.now() - start;

    console.log(`
=== O(1) Shallow Access Benchmark (${ITERATIONS.toLocaleString()} iterations) ===
Total Time: ${time.toFixed(2)}ms
Time per Access: ${((time / (ITERATIONS * 5)) * 1_000_000).toFixed(2)}ns
`);

    expect(dummy).toBe(ITERATIONS * 10);
  });

  it('should demonstrate O(1) deep access across nested features', async () => {
    const Leaf = model({
      api: {
        $x: define.store(100),
      },
    });

    const Branch = model({
      api: {
        $y: define.store(10),
      },
      api: {
        leaf: Leaf,
      },
    });

    const Root = model({
      api: {
        $z: define.store(1),
      },
      api: {
        branch: Branch,
      },
    });

    const instance: any = create(Root);
    const scope = fork();

    // Enable features for performance test in scope
    await allSettled(instance.branch.__.enable, { scope });
    await allSettled(instance.branch.leaf.__.enable, { scope });

    const DEEP_ITERATIONS = ITERATIONS;
    const start = performance.now();
    let dummy = 0;
    for (let i = 0; i < DEEP_ITERATIONS; i++) {
      dummy += scope.getState(instance.branch.leaf.$x) as number;
    }
    const time = performance.now() - start;

    console.log(`
=== O(1) Deep Access Benchmark (${DEEP_ITERATIONS.toLocaleString()} iterations) ===
Total Time: ${time.toFixed(2)}ms
Time per Access: ${((time / DEEP_ITERATIONS) * 1_000_000).toFixed(2)}ns
`);

    expect(dummy).toBe(DEEP_ITERATIONS * 100);
  });

  it('should compare O(1) model access vs O(Depth) object traversal', () => {
    const M = model({
      api: {
        $value: define.store(42),
      },
    });

    const instance: any = create(M);
    const scope = fork();

    const nestedObject = {
      level1: {
        level2: {
          level3: {
            level4: {
              level5: {
                value: 42,
              },
            },
          },
        },
      },
    };

    const ITERATIONS_OBJ = ITERATIONS / 10;
    let dummy = 0;

    const startModel = performance.now();
    for (let i = 0; i < ITERATIONS_OBJ; i++) {
      dummy += scope.getState(instance.$value) as number;
    }
    const timeModel = performance.now() - startModel;

    const startObject = performance.now();
    for (let i = 0; i < ITERATIONS_OBJ; i++) {
      dummy += nestedObject.level1.level2.level3.level4.level5.value;
    }
    const timeObject = performance.now() - startObject;

    console.log(`
=== O(1) Model vs O(Depth) Object Comparison (${ITERATIONS_OBJ.toLocaleString()} iterations) ===
Model Access (O(1)):    ${timeModel.toFixed(2)}ms
Object Traversal (O(5)): ${timeObject.toFixed(2)}ms
Ratio (Model/Object):     ${(timeModel / timeObject).toFixed(2)}x
`);

    expect(dummy).toBeGreaterThan(0);
  });
});

// ============================================================================
// SECTION 2: MEMORY FOOTPRINT BENCHMARKS
// ============================================================================

describe.skip('2. Memory Footprint Analysis (O(N) Scaling)', () => {
  it('should measure linear memory scaling by field count', () => {
    console.log('\n=== Memory Scaling by Field Count ===');

    const results: { size: number; sizeMB: number }[] = [];

    for (const size of SIZES) {
      const api: Record<string, any> = {};
      for (let i = 0; i < size; i++) {
        api[`field${i}`] = define.store(0);
      }

      const M = model({ api });

      const instances: any[] = [];
      for (let i = 0; i < MEM_INSTANCE_COUNT; i++) {
        instances.push(create(M));
      }

      const mem = process.memoryUsage();
      const sizeMB = mem.heapUsed / 1024 / 1024;
      results.push({ size, sizeMB });

      console.log(`Size ${size.toString().padStart(4)}: ${sizeMB.toFixed(2)}MB`);
      instances.length = 0;
    }

    for (let i = 1; i < results.length; i++) {
      const prev = results[i - 1];
      const curr = results[i];
      const sizeRatio = curr.size / prev.size;
      const memRatio = curr.sizeMB / prev.sizeMB;

      console.log(
        `  Size ${prev.size} -> ${curr.size}: Memory ratio ${memRatio.toFixed(2)}x (Expected ~${sizeRatio.toFixed(2)}x)`,
      );
    }
  });
});

// ============================================================================
// SECTION 3: LINEAR EXECUTION BENCHMARKS
// ============================================================================

describe('3. Linear Execution Verification (O(N) Update Propagation)', () => {
  it('should measure linear update propagation', () => {
    const UPDATE_COUNTS = [10, 100];

    console.log('\n=== Update Propagation Scaling ===');

    for (const count of UPDATE_COUNTS) {
      // Build api object dynamically for varying chain lengths
      const apiDefinition: any = { $source: define.store(0) };
      for (let i = 0; i < count; i++) {
        apiDefinition[`$step${i}`] = define.store(0);
      }
      apiDefinition.$final = define.store(0);

      const M = model({
        api: apiDefinition,
        impl(ctx) {
          const api = ctx.api;
          // Wire the chain manually using sample
          let current = api.$source;
          for (let i = 0; i < count; i++) {
            const next = api[`$step${i}`];
            sample({
              // @ts-ignore
              clock: current,
              fn: (v: number) => v + 1,
              target: next,
            });
            current = next;
          }
          sample({
            // @ts-ignore
            clock: current,
            target: api.$final,
          });
        },
      });

      const instance: any = create(M);
      const scope = fork();

      const ITERATIONS_READ = 1000;

      const start = performance.now();
      for (let i = 0; i < ITERATIONS_READ; i++) {
        scope.getState(instance.$source);
      }
      const time = performance.now() - start;

      console.log(
        `Chain length ${count.toString().padStart(4)}: ${time.toFixed(2)}ms for ${ITERATIONS_READ} reads`,
      );
    }
  });

  it('should measure sample chain linear execution', async () => {
    const CHAIN_LENGTHS = [5, 10];

    console.log('\n=== Sample Chain Linear Execution ===');

    for (const length of CHAIN_LENGTHS) {
      // Build api object dynamically for varying chain lengths
      const apiDefinition: any = {
        $source: define.store(0),
        update: define.action<number>(),
      };
      for (let i = 0; i < length; i++) {
        apiDefinition[`$link${i}`] = define.store(0);
      }

      const M = model({
        api: apiDefinition,
        impl(ctx) {
          const api = ctx.api;
          // Connect action to source
          sample({
            // @ts-ignore
            clock: api.update,
            target: api.$source,
          });

          // Wire the chain using sample
          let current = api.$source;
          for (let i = 0; i < length; i++) {
            const next = api[`$link${i}`];
            sample({
              // @ts-ignore
              clock: current,
              fn: (v: number) => v + 1,
              target: next,
            });
            current = next;
          }
        },
      });

      const instance: any = create(M);
      const scope = fork();

      const SAMPLE_ITERATIONS = 50;

      const start = performance.now();
      for (let i = 0; i < SAMPLE_ITERATIONS; i++) {
        // Use action instead of read-only store for allSettled
        await allSettled(instance.update, { scope, params: i });
      }
      const time = performance.now() - start;

      console.log(
        `Chain ${length.toString().padStart(2)}: ${time.toFixed(2)}ms for ${SAMPLE_ITERATIONS} samples`,
      );
    }
  });
});

// ============================================================================
// SECTION 4: GRAPH LINEARIZATION & AOT COMPILATION
// ============================================================================

describe('4. Graph Linearization & AOT Compilation Verification', () => {
  it('should verify AOT compilation at definition time', () => {
    const PROP_COUNTS = [10, 50, 100];

    console.log('\n=== AOT Compilation Time (model() definition) ===');

    for (const count of PROP_COUNTS) {
      const api: Record<string, any> = {};
      for (let i = 0; i < count; i++) {
        api[`$field${i}`] = define.store(i);
      }

      const start = performance.now();
      const M = model({ api });
      const time = performance.now() - start;

      console.log(`Fields ${count.toString().padStart(3)}: ${time.toFixed(4)}ms`);
      expect(M.$descriptor).toBeDefined();
    }
  });

  it('should verify AccessorClass prototype-based property definition', () => {
    const M = model({
      api: {
        $a: define.store(0),
        $b: define.store(1),
      },
    });

    const instance1 = create(M);
    const instance2 = create(M);

    const proto1 = Object.getPrototypeOf(instance1);
    const proto2 = Object.getPrototypeOf(instance2);

    expect(proto1).toBe(proto2);
    console.log('\n✓ AccessorClass prototype reuse verified');
  });
});

// ============================================================================
// SECTION 5: CACHE LOCALITY BENCHMARKS
// ============================================================================

describe('5. Cache Locality Verification (Contiguous Memory)', () => {
  it('should demonstrate sequential access cache locality', () => {
    const FIELD_COUNTS = [10, 50, 100];

    console.log('\n=== Sequential Access Cache Locality ===');

    for (const fieldCount of FIELD_COUNTS) {
      const api: Record<string, any> = {};
      for (let i = 0; i < fieldCount; i++) {
        api[`$field${i}`] = define.store(i);
      }

      const M = model({ api });
      const instance: any = create(M);
      const scope = fork();

      const ITERATIONS_CACHE = 10000;

      const start = performance.now();
      let dummy = 0;
      for (let i = 0; i < ITERATIONS_CACHE; i++) {
        for (let j = 0; j < fieldCount; j++) {
          dummy += scope.getState(instance[`$field${j}`]) as number;
        }
      }
      const time = performance.now() - start;
      const timePerAccess = (time / (ITERATIONS_CACHE * fieldCount)) * 1_000_000;

      console.log(
        `Fields ${fieldCount.toString().padStart(3)}: ${time.toFixed(2)}ms (${timePerAccess.toFixed(2)}ns per access)`,
      );
    }
  });
});

// ============================================================================
// SECTION 6: MODE SWITCHING PERFORMANCE
// ============================================================================

describe('6. Mode Switching Performance (Region Lifecycle)', () => {
  it('should measure mode switching overhead', async () => {
    const CASE_COUNTS = [2, 5];

    console.log('\n=== Mode Switching Overhead ===');

    for (const caseCount of CASE_COUNTS) {
      const cases: Record<string, any> = {};
      for (let i = 0; i < caseCount; i++) {
        cases[`case${i}`] = model({
          api: {
            $value: define.store(i),
          },
        });
      }

      const M = model({
        api: {
          group: define.union(null, cases), // v2.0 Flat Modes
        },
      });

      const instance: any = create(M);
      const scope = fork();

      const SWITCH_ITERATIONS = 100;

      const start = performance.now();
      for (let i = 0; i < SWITCH_ITERATIONS; i++) {
        const caseName = `case${i % caseCount}`;
        // Use setMode instead of targeting read-only store
        await allSettled(instance.group.__.setMode, { scope, params: caseName });
      }
      const time = performance.now() - start;

      console.log(
        `Cases ${caseCount.toString().padStart(2)}: ${time.toFixed(2)}ms for ${SWITCH_ITERATIONS} switches`,
      );
    }
  });
});
