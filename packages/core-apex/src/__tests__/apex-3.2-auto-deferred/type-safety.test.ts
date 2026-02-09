/**
 * APEX 3.2: Type Safety and Validation Tests
 */

import { describe, it, expect } from 'vitest';
import { createStore } from 'effector';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: Type Safety and Validation', () => {
  it('should not mutate original model config when marking as deferred', () => {
    const ChildWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    // Store original config
    const originalConfig = ChildWithDeps._config;
    
    const ParentModel = model({
      api: { child: ChildWithDeps },
      impl: ({ create }) => {
        // Use createStore to provide an actual store, not define.store()
        const child = create(ChildWithDeps, {
          deps: { $value: createStore(42) },
        });
        return { child };
      },
    });
    
    create({ model: ParentModel });
    
    // Original config should not have deferred flag added
    expect(ChildWithDeps._config).toBe(originalConfig);
  });

  it('should handle model re-use across multiple parents with different contexts', () => {
    const ReusableChild = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const ParentA = model({
      api: {
        $val: define.store(10),
        child: ReusableChild,
      },
      impl: ({ api, create }) => {
        const child = create(ReusableChild, {
          deps: { $value: api.$val },
        });
        return { child };
      },
    });
    
    const ParentB = model({
      api: {
        $val: define.store(20),
        child: ReusableChild,
      },
      impl: ({ api, create }) => {
        const child = create(ReusableChild, {
          deps: { $value: api.$val },
        });
        return { child };
      },
    });
    
    const instanceA = create({ model: ParentA });
    const instanceB = create({ model: ParentB });
    
    expect(instanceA.child).toBeDefined();
    expect(instanceB.child).toBeDefined();
    // Should be separate instances
    expect(instanceA.child).not.toBe(instanceB.child);
  });
});
