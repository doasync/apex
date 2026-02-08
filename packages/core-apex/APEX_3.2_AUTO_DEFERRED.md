# APEX 3.1 Auto-Deferred Comprehensive Implementation Plan

## Overview

Auto-deferring should work for **all** Apex 3.0 structs: models, unions, groups.

## Problem Statement

Per the APEX 3.1 specification, models with `deps` should **automatically** be treated as `deferred` - meaning:
1. They are NOT available in the parent's `api` parameter in `impl`
2. They must be created via `create()` + returned from `impl`

Currently, only `union` and `group` with explicit `deferred: true` are deferred. Models with `deps` are NOT automatically deferred.

## Current vs Required Behavior

### Current (Incorrect)
```typescript
const ChildModel = model({
  deps: { $value: define.store(0) },
  impl: ({ deps }) => { ... }
});

const ParentModel = model({
  api: { child: ChildModel },  // NOT auto-deferred
  impl: ({ api }) => {
    api.child;  // Available - WRONG!
  }
});
```

### Required (Correct)
```typescript
const ChildModel = model({
  deps: { $value: define.store(0) },
  impl: ({ deps }) => { ... }
});

const ParentModel = model({
  api: { child: ChildModel },  // Auto-deferred (has deps)
  impl: ({ api, create }) => {
    // api.child NOT available (correct!)
    const child = create(ChildModel, { deps: { $value: api.$someValue } });
    return { child };
  }
});
```

## Key Requirements

### 1. Model-Level `deferred` Param

Add `deferred` option to `ModelConfig`:

```typescript
const MyModel = model({
  deferred: true,  // NEW: Explicitly mark as deferred
  deps: { ... },
  api: { ... },
  impl: ({ deps, api }) => { ... }
});
```

### 2. Auto-Deferred Rules

| Struct Type | Auto-Deferred When |
|-------------|-------------------|
| **Model** | Has `deps` with required (non-optional) dependencies |
| **Union** | ANY variant model has deps OR explicitly `deferred: true` |
| **Group** | ANY member model has deps OR explicitly `deferred: true` |

### 3. Explicit `deferred: false` Behavior

When developer explicitly passes `deferred: false` to a struct with required deps:

```typescript
const ParentModel = model({
  api: {
    // Child has deps, but parent forces non-deferred
    child: ChildWithDeps,  // deferred: false (implicit via parent's need)
  },
  impl: ({ api }) => {
    // api.child IS available but is "dumb shell"
    // - Has units defined in api
    // - impl() was NOT run
    // - Must call create() or api.child.__.enable() to activate
  }
});
```

**"Dumb Shell" = Pre-created but without running impl()**
- Units (stores, events) are created and available
- No wiring/connections established
- `impl()` not executed
- Can be "activated" later with deps

## Implementation Details

### Phase 1: Add `deferred` to ModelConfig Types

**File:** `packages/core-apex/src/types.ts`

Add `deferred?: boolean` to `ModelConfig` interface.

### Phase 2: Update Descriptor Analysis

**File:** `packages/core-apex/src/descriptor.ts`

#### 2.1 Model Auto-Deferred Detection

```typescript
if (kind === 'model') {
  const model = def;
  propDesc.model = model;
  const desc = model.$descriptor || analyzeModel(model._config);
  propDesc.offset = offset - 1;
  offset += desc.totalSize;
  
  // Check if model should be auto-deferred
  const modelConfig = model._config || {};
  const hasDeps = modelConfig.deps && Object.keys(modelConfig.deps).some(
    key => !modelConfig.deps[key].optional
  );
  const isDeferred = modelConfig.deferred === true || (hasDeps && modelConfig.deferred !== false);
  
  if (isDeferred) {
    deferredKeys.push(key);
    propDesc.deferred = true;
    propDesc.hasRequiredDeps = hasDeps;
  }
}
```

#### 2.2 Union Auto-Deferred Detection (Recursive)

```typescript
else if (kind === 'union') {
  propDesc.union = def;
  const variants: any = {};
  let anyVariantHasDeps = false;
  
  for (const vKey in def.variants) {
    const vModel = def.variants[vKey];
    const vDesc = vModel.$descriptor || analyzeModel(vModel._config);
    variants[vKey] = { offset, descriptor: vDesc };
    offset += vDesc.totalSize;
    
    // Check if this variant has required deps
    const vConfig = vModel._config || {};
    if (vConfig.deps && Object.keys(vConfig.deps).some(k => !vConfig.deps[k].optional)) {
      anyVariantHasDeps = true;
    }
  }
  
  propDesc.variants = variants;
  unionManagers.push({ key, variants, initial: def.initial });
  
  // Union is deferred if: explicitly deferred OR any variant has required deps
  const isDeferred = def.deferred === true || (anyVariantHasDeps && def.deferred !== false);
  
  if (isDeferred) {
    deferredKeys.push(key);
    propDesc.deferred = true;
    propDesc.variantsNeedDeps = anyVariantHasDeps;
  }
}
```

#### 2.3 Group Auto-Deferred Detection (Recursive)

```typescript
else if (kind === 'group') {
  propDesc.group = def;
  const members: any = {};
  let anyMemberHasDeps = false;
  
  for (const mKey in def.members) {
    const mModel = def.members[mKey];
    const mDesc = mModel.$descriptor || analyzeModel(mModel._config);
    members[mKey] = { offset, descriptor: mDesc };
    offset += mDesc.totalSize;
    
    // Check if this member has required deps
    const mConfig = mModel._config || {};
    if (mConfig.deps && Object.keys(mConfig.deps).some(k => !mConfig.deps[k].optional)) {
      anyMemberHasDeps = true;
    }
  }
  
  propDesc.members = members;
  groupManagers.push({ key, members, initial: def.initial });
  
  // Group is deferred if: explicitly deferred OR any member has required deps
  const isDeferred = def.deferred === true || (anyMemberHasDeps && def.deferred !== false);
  
  if (isDeferred) {
    deferredKeys.push(key);
    propDesc.deferred = true;
    propDesc.membersNeedDeps = anyMemberHasDeps;
  }
}
```

### Phase 3: Handle `deferred: false` with Dumb Shell Creation

**File:** `packages/core-apex/src/factory.ts`

When a model/union/group has required deps but `deferred: false` is set:

1. **Create the shell/accessor** - Units are materialized
2. **Skip impl() execution** - No wiring/connections
3. **Mark as "needs activation"** - impl() runs when activated with deps

```typescript
// In materializeModel or similar:
if (propDesc.deferred && propDesc.hasRequiredDeps && config.deferred === false) {
  // Create dumb shell: units only, no impl
  const shell = createDumbShell(modelConfig);
  // Store for later activation
  shell.__.needsDeps = true;
  shell.__.pendingImpl = true;
}
```

### Phase 4: Update Factory to Handle Dumb Shells

When accessing a dumb shell:
- Units work normally (stores, events)
- But accessing anything that requires impl() wiring throws or returns UNREACHABLE

When activating a dumb shell with deps:
```typescript
// In enable() or similar:
if (this.needsDeps && deps) {
  this.injectDeps(deps);
  this.runImpl(); // Now run the impl with deps available
  this.needsDeps = false;
}
```

## Test Cases

### Test 1: Model with required deps is auto-deferred

```typescript
const ChildWithDeps = model({
  deps: {
    $value: define.store(0),  // Required dep
  },
  api: { $data: define.store('') },
  impl: ({ deps }) => { ... }
});

const Parent = model({
  api: {
    $score: define.store(0),
    child: ChildWithDeps,  // Auto-deferred because ChildWithDeps has deps
  },
  impl: ({ api, create }) => {
    expect(api.child).toBeUndefined();  // NOT in api
    const child = create(ChildWithDeps, { deps: { $value: api.$score } });
    return { child };
  }
});
```

### Test 2: Model with only optional deps is NOT auto-deferred

```typescript
const ChildWithOptionalDeps = model({
  deps: {
    $value: define.store(0).optional(),  // Optional dep
  },
  api: { $data: define.store('') },
});

const Parent = model({
  api: {
    child: ChildWithOptionalDeps,  // NOT deferred (only optional deps)
  },
  impl: ({ api }) => {
    expect(api.child).toBeDefined();  // IS in api
    return {};
  }
});
```

### Test 3: Union with variant having deps is auto-deferred

```typescript
const VariantWithDeps = model({
  deps: { $value: define.store(0) },
  api: { $data: define.store('') },
});

const VariantNoDeps = model({
  api: { $data: define.store('') },
});

const MyUnion = define.union({
  variants: {
    withDeps: VariantWithDeps,  // Has deps
    noDeps: VariantNoDeps,      // No deps
  },
  initial: 'noDeps',
  // Auto-deferred because 'withDeps' variant has deps
});

const Parent = model({
  api: {
    state: MyUnion,  // Auto-deferred
  },
  impl: ({ api, create }) => {
    expect(api.state).toBeUndefined();  // NOT in api
    const state = create(MyUnion);  // Create with deps for specific variant
    return { state };
  }
});
```

### Test 4: Explicit `deferred: false` creates dumb shell

```typescript
const ChildWithDeps = model({
  deps: { $value: define.store(0) },
  api: { $data: define.store('') },
  impl: ({ deps, api }) => {
    // Wiring that depends on deps
    sample({ clock: deps.$value, target: api.$data });
  }
});

const Parent = model({
  api: {
    child: ChildWithDeps,  // Will use deferred: false behavior
  },
  impl: ({ api }) => {
    // api.child IS available but is "dumb shell"
    expect(api.child).toBeDefined();
    expect(api.child.$data).toBeDefined();  // Units exist
    // But no wiring yet (impl not run)
    
    // Can activate later with deps
    api.child.__.enable({ deps: { $value: createStore(42) } });
  }
});
```

### Test 5: Group with member having deps is auto-deferred

```typescript
const MemberWithDeps = model({
  deps: { $value: define.store(0) },
  api: { $data: define.store('') },
});

const MyGroup = define.group({
  members: {
    withDeps: MemberWithDeps,  // Has deps
    noDeps: model({ api: {} }), // No deps
  },
  initial: ['noDeps'],
  // Auto-deferred because 'withDeps' member has deps
});

const Parent = model({
  api: {
    features: MyGroup,  // Auto-deferred
  },
  impl: ({ api, create }) => {
    expect(api.features).toBeUndefined();  // NOT in api
    const features = create(MyGroup);
    return { features };
  }
});
```

## Files to Modify

| File | Change |
|------|--------|
| `packages/core-apex/src/types.ts` | Add `deferred?: boolean` to ModelConfig |
| `packages/core-apex/src/descriptor.ts` | Add auto-deferred detection for models, unions, groups |
| `packages/core-apex/src/factory.ts` | Handle dumb shell creation and deferred activation |
| `packages/core-apex/src/lifecycle.ts` | Support activating dumb shells with deps injection |
| Test files | Update tests to match new behavior |

## Backward Compatibility

This is a **breaking change** for models that:
1. Have `deps` defined
2. Are referenced in parent's `api` without explicit `deferred` handling

These models will now:
- NOT be available in parent's `api` parameter
- Require `create()` + `return` from `impl`

This aligns with the APEX 3.1 specification and prevents accidental zombie access to models that need dependencies.

## Migration Path

For existing code with models that have deps:

**Option 1: Embrace new pattern (recommended)**
```typescript
// Before
const Parent = model({
  api: { child: ChildWithDeps },
  impl: ({ api }) => {
    api.child.$data;  // Direct access
  }
});

// After
const Parent = model({
  api: { child: ChildWithDeps },
  impl: ({ api, create }) => {
    const child = create(ChildWithDeps, { deps: { $value: api.$value } });
    child.$data;  // Access on created instance
    return { child };
  }
});
```

**Option 2: Force non-deferred (dumb shell)**
```typescript
const Parent = model({
  api: { 
    child: ChildWithDeps.mapGeneric({ deferred: false })  // If supported
  },
  impl: ({ api }) => {
    // api.child is dumb shell, activate later
    api.child.__.enable({ deps: { $value: createStore(0) } });
  }
});
```

Note: We may need a way to pass `deferred: false` at the parent level, not model level.
