# APEX 3.1 Implementation Plan

## Executive Summary

APEX 3.1 fixes the Factory API to support proper structural type replacement from `impl`. The core insight is that **`create()` must be the universal factory** - it returns a complete, manager-enabled accessor that can seamlessly replace blueprinted instances via `return` from `impl`.

## Architecture Overview

### The Two-Phase Pattern

```mermaid
graph TB
    subgraph Phase1[Phase 1: Blueprint/Definition]
        A[model({ api, impl })] --> B[Define API Structure]
        B --> C[Analyze Model]
        C --> D[Generate AccessorClass]
    end
    
    subgraph Phase2[Phase 2: Runtime/Instance]
        E[create({ model })] --> F[Allocate Memory]
        F --> G[Materialize Shell]
        G --> H[Wire Impl]
        H --> I[Return Instance]
    end
    
    Phase1 --> Phase2
```

### The APEX 3.1 Problem & Solution

```mermaid
graph LR
    subgraph Before[Before: Broken Pattern]
        A1[api.state = GameState] --> B1[Blueprint Shell Created]
        B1 --> C1[impl creates via create]
        C1 --> D1[Raw Instance - NO Manager]
        D1 --> E1[return { state }]
        E1 --> F1[Manager API Lost!]
    end
    
    subgraph After[After: Fixed Pattern]
        A2[api.state = GameState] --> B2[Blueprint Shell Created]
        B2 --> C2[impl creates via create]
        C2 --> D2[Complete Accessor WITH Manager]
        D2 --> E2[return { state }]
        E2 --> F2[Manager Preserved!]
    end
```

## Implementation Phases

### Phase 1: Deferred Flag Support

**Goal**: Add the `deferred` flag to structural type definitions

#### 1.1 Update Type Definitions

```typescript
// definitions.ts
export type UnionDefinition = {
  kind: 'union';
  variants: Record<string, any>;
  initial: string | null;
  deferred?: boolean;  // NEW
};

export type GroupDefinition = {
  kind: 'group';
  members: Record<string, any>;
  initial: string[] | null;
  deferred?: boolean;  // NEW
};
```

#### 1.2 Update define.union() and define.group()

```typescript
// Full config with deferred
const GameState = define.union({
  variants: { winning: WinningModel, losing: LosingModel },
  initial: 'winning',
  deferred: true,  // Requires deps, must be created in impl
});

// Shorthand remains unchanged
const SimpleState = define.union('winning', {
  winning: WinningModel,
  losing: LosingModel,
});
```

### Phase 2: Type Safety - Conditional API Exposure

**Goal**: TypeScript enforces that deferred types are NOT in `api` param but MUST be returned

#### 2.1 ModelConfig Type Update

```typescript
// types.ts - Update ModelConfig to track deferred keys
type ModelConfig<Props, deps, Result, DeferredKeys extends string = never> = {
  api: Props;
  impl?: (context: {
    // Deferred keys are EXCLUDED from api param
    api: Omit<InferApi<Props>, DeferredKeys>;
    deps: InferDeps<deps>;
    __: LifecycleControls;
  }) => Result;
};
```

#### 2.2 Return Type Enforcement

```typescript
// Result must include all deferred keys
type RequiredReturn<DeferredKeys extends string> = {
  [K in DeferredKeys]: any;
};

// Update model() signature to enforce return type
function model<Props, deps, Result extends RequiredReturn<DeferredKeys>, DeferredKeys extends string>(
  config: ModelConfig<Props, deps, Result, DeferredKeys>
): Model<Props, deps, Result>;
```

### Phase 3: Descriptor Analysis

**Goal**: Update `analyzeModel()` to track deferred structural types

#### 3.1 Update ModelDescriptor

```typescript
// descriptor.ts
export interface ModelDescriptor {
  // ... existing fields
  unionManagers: UnionManagerMetadata[];
  groupManagers: GroupManagerMetadata[];
  deferredKeys: string[];  // NEW: Track which api keys are deferred
}
```

#### 3.2 Modify analyzeModel()

```typescript
function analyzeModel(config: ModelConfig): ModelDescriptor {
  // ... existing analysis
  
  // NEW: Track deferred structural types
  const deferredKeys: string[] = [];
  
  for (const key in config.api) {
    const def = config.api[key];
    if (isUnionDefinition(def) && def.deferred) {
      deferredKeys.push(key);
    } else if (isGroupDefinition(def) && def.deferred) {
      deferredKeys.push(key);
    }
  }
  
  return {
    // ... existing fields
    deferredKeys,
  };
}
```

### Phase 4: Factory Implementation

**Goal**: Ensure `create()` works correctly for structural types and wiring is preserved

#### 4.1 Current State (Already Implemented!)

The factory already handles APEX 3.1 patterns (factory.ts lines 680-820):

```typescript
// APEX 3.1: Handle union/group properties returned from create()
if (propDef && (propDef.kind === 'union' || propDef.kind === 'group')) {
  if (val && typeof val === 'object' && val.__) {
    // Merge variant accessors
    // Wire up dependencies
    // Rewire manager's set event
  }
}
```

#### 4.2 Wiring Preservation Strategy

```mermaid
graph TB
    subgraph WiringPreservation[Wiring Preservation Flow]
        A[Blueprint Phase] --> B[Create Shells]
        B --> C[Establish Wiring to Shells]
        C --> D[impl() runs create()]
        D --> E[Create Real Instances]
        E --> F[Wire Real to Shell]
        F --> G[Shell becomes Proxy]
    end
```

**Implementation in wireImpl()**:

1. Blueprinted shells are allocated during materialization
2. Any wiring to blueprinted shells is preserved
3. When `create()` returns an instance:
   - Wire real instance's units to blueprinted shell's units
   - Wire real instance's deps to blueprinted shell's deps
   - Rewire manager controls to affect blueprinted variants

### Phase 5: Testing Strategy

#### 5.1 Core Functionality Tests

```typescript
describe('APEX 3.1: Universal Factory Pattern', () => {
  it('should return complete accessor with manager API from create()', () => {
    const state = create({ model: GameState });
    expect(state.__).toBeDefined();
    expect(state.__.set).toBeInstanceOf(Function);
    expect(state.__.$current).toBeDefined();
  });

  it('should preserve manager API when returned from impl', () => {
    const game = create({ model: GameModel });
    expect(game.state.__.set).toBeInstanceOf(Function);
    expect(game.state.__.$current).toBeDefined();
  });

  it('should wire dependencies through returned instance', () => {
    const game = create({ model: GameModel });
    // Score change should propagate to variants through injected deps
  });
});
```

#### 5.2 Type Safety Tests

```typescript
describe('APEX 3.1: Type Safety', () => {
  it('should not allow deferred types in api param', () => {
    // TypeScript error: Property 'state' does not exist
    // api.state would be undefined in impl's api param
  });

  it('should require deferred types in return', () => {
    // TypeScript error: Property 'state' is missing in return type
  });
});
```

#### 5.3 Wiring Preservation Tests

```typescript
describe('APEX 3.1: Wiring Preservation', () => {
  it('should preserve wiring established before create()', () => {
    // Setup wiring before calling create()
    // Return instance
    // Wiring should still work
  });

  it('should support multiple structural types returned', () => {
    // Return multiple unions/groups from impl
    // All should have proper manager API
  });
});
```

## Migration Guide

### From APEX 3.0 to 3.1

**Before (Still Works)**:
```typescript
const GameState = define.union('draw', {
  draw: DrawModel,
  winning: WinningModel,
});

const GameModel = model({
  api: {
    state: GameState,
    $score: define.store(0),
  },
  impl: ({ api }) => {
    const state = create({
      model: GameState,
      sharedDeps: { $score: api.$score },
    });
    return { state };
  },
});
```

**After (With deferred flag - Optional Enhancement)**:
```typescript
const GameState = define.union({
  initial: 'draw',
  variants: {
    draw: DrawModel,
    winning: WinningModel,
  },
  deferred: true,  // Mark as deferred for type safety
});

const GameModel = model({
  api: {
    state: GameState,  // Not available in api param (type-safe)
    $score: define.store(0),
  },
  impl: ({ api }) => {
    // TypeScript: api.state is NOT available here
    
    const state = create({
      model: GameState,
      sharedDeps: { $score: api.$score },
    });
    
    // TypeScript: MUST return state to satisfy api contract
    return { state };
  },
});
```

## Implementation Checklist

- [ ] Add `deferred?: boolean` to UnionDefinition and GroupDefinition
- [ ] Update `define.union()` and `define.group()` full config signatures
- [ ] Add `deferredKeys` to ModelDescriptor
- [ ] Update `analyzeModel()` to track deferred keys
- [ ] Update TypeScript types for conditional API exposure
- [ ] Implement return type enforcement
- [ ] Verify existing factory wiring preservation works correctly
- [ ] Add comprehensive test suite
- [ ] Update documentation
- [ ] Verify game-apex tests pass

## Key Files to Modify

1. `packages/core-apex/src/definitions.ts` - Add deferred flag
2. `packages/core-apex/src/types.ts` - Update ModelConfig types
3. `packages/core-apex/src/descriptor.ts` - Track deferred keys
4. `packages/core-apex/src/factory.ts` - Verify wiring preservation (mostly done)
5. `packages/core-apex/src/__tests__/v3-structural-types.test.ts` - Add tests
6. `apps/game-apex/src/game/model.ts` - Update example if needed

## Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Type complexity | Medium | Medium | Use thorough type tests |
| Breaking changes | Low | High | Maintain backward compatibility |
| Performance | Low | Low | Benchmark wiring sync |
| Edge cases | Medium | Medium | Extensive test coverage |
