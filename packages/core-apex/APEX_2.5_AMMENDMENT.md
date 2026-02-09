Here is the completely revised **Apex 3.0 Architecture Resolution** document. It formalizes the concepts of Unions and Groups as first-class structural definitions and establishes the new Dependency Injection patterns in the Factory.

---

# Apex 3.0 Architecture Resolution: The Structural Type System

**Status:** APPROVED
**Date:** Feb 2026
**Version:** 3.0.1
**Target:** Formalize Structural Types (Unions/Groups), Shorthand Signatures, and Advanced Factory Dependency Injection.

---

## Executive Summary

Apex v3.0 introduces a strict **Structural Type System** to the definition layer. We move beyond simple "Models" to support algebraic composition directly.

1.  **New Primitive:** **`define.union`** (Closed Sum Type / Radio Buttons). Replaces the confusion of "Enums" vs "Modes".
2.  **New Primitive:** **`define.group`** (Product Type / Checkboxes). Represents bundles of features with independent lifecycle controls.
3.  **Factory Injection:** Dependency definition is removed from blueprints. Dependencies (`deps` and `sharedDeps`) are injected exclusively via the `create()` factory, enabling context-specific wiring for structural variants.

---

## 1. Structural Primitives

We introduce two first-class structural definitions. These are **Blueprints**, not live instances. Both support **Full Configuration** and **Shorthand** signatures.

### 1.1 `define.union` (Closed Sum Type / XOR)

Represents a mutually exclusive set of models. Only one variant is active at a time. Equivalent to Rust `enum`.

#### Signatures

```typescript
// 1. Full Configuration
define.union({
  variants: Record<string, Blueprint>,
  initial?: string // Key of the default active variant
});

// 2. Shorthand with Default
define.union(initialKey: string, variants: Record<string, Blueprint>);

// 3. Shorthand without Default (Starts as null)
define.union(null, variants: Record<string, Blueprint>);
```

#### Examples

```typescript
// Explicit Config
const GameState = define.union({
  variants: { Playing, Paused },
  initial: 'Playing',
});

// Shorthand
const TabState = define.union('home', {
  home: HomeModel,
  settings: SettingsModel,
});
```

### 1.2 `define.group` (Product Type / AND)

Represents a composition of models that function as a cohesive unit (Bundle) but maintain individual identity. Unlike a standard Model, a Group exposes granular lifecycle control for its members ($current is `Store<string[]>`).

#### Signatures

```typescript
// 1. Full Configuration
define.group({
  members: Record<string, Blueprint>,
  initial?: string[] // Keys of members active by default. If omitted, ALL are active.
});

// 2. Shorthand with Specific Defaults
define.group(initialKeys: string[], members: Record<string, Blueprint>);

// 3. Shorthand (All Active) - Just passing the map
// NOTE: To avoid ambiguity with Full Config, this might need a specific wrapper or
// we assume if arg1 has no 'members' key, it's a map.
// OR: We enforce array arg for shorthand:
define.group(null, members: Record<string, Blueprint>); // Starts with NONE active
```

#### Examples

```typescript
// Full Config (Subset active)
const PlayerBundle = define.group({
  members: { pos: Transform, hp: Health, render: Sprite },
  initial: ['pos', 'hp'], // 'render' invisible initially
});

// Shorthand (Specifics)
const DevTools = define.group(['logger'], {
  logger: LoggerModel,
  inspector: InspectorModel,
});
```

---

## 2. The Unified Structural API

Models, Unions, and Groups are composed fractally within the `api` block.

```typescript
const GameLevel = model({
  // Blueprints only. No dependency injection here.
  api: {
    // 1. Primitive
    $time: define.store(0),

    // 2. Union (Radio Button Logic)
    state: GameState,

    // 3. Group (Checkbox Logic)
    player: PlayerBundle,

    // 4. Standard Nested Model (Static Feature - implicitly a Group of 1)
    physics: PhysicsSystem,
  },
});
```

---

## 3. The Factory: Advanced Injection Strategy

The `create` factory is upgraded to support **Granular Dependency Injection**. This allows the orchestrator to provide specific dependencies to specific variants of a Union or members of a Group without polluting the shared scope.

### 3.1 The `create` Signature

```typescript
const instance = create({
  model: Blueprint,

  // A. Lifecycle Configuration
  initial: string,      // For Unions (Active Variant Key)
  initial: string[],    // For Groups (Active Member Keys)
  isActive: boolean,    // For Standard Models

  // B. Specific Dependencies (Targeted)
  // Keys correspond to Variant Names (Union) or Member Names (Group)
  deps: {
    [ChildKey]: {
      depName: UnitOrInstance
    }
  },

  // C. Shared Dependencies (Broadcast)
  // Injected into ALL children if they require it and it wasn't provided in `deps`
  sharedDeps: {
    depName: UnitOrInstance
  }
});
```

### 3.2 Injection Logic (Resolution Order)

When instantiating a member `MemberA` (e.g., "GameOver" variant) which requires dependency `logger`:

1.  Check `deps.GameOver.logger`.
2.  If missing, check `sharedDeps.logger`.
3.  If missing, throw **DependencyActivationError**.

### 3.3 Example: Union Injection

```typescript
const instance = create({
  model: GameState, // Union
  initial: 'GameOver',

  // 1. Specific deps for specific cases
  deps: {
    GameOver: {
      onRestart: root.api.restart,
      $finalScore: root.api.$score,
    },
    // "Playing" variant needs controls, GameOver doesn't
    Playing: {
      controls: root.input,
    },
  },

  // 2. Shared deps for ALL cases
  sharedDeps: {
    logger: globalLogger.api,
  },
});
```

---

## 4. Unified Accessor Patterns

### 4.1 Union Accessors (Switchboard)

Accessing a Union provides the **Switchboard Controller**.

- `instance.state.Playing.__`: The shell of the Playing variant.
  - `enable`: EventCallable<void> (Switch to this variant).
  - `$active`: Store<boolean>.
- `instance.state.__.$current`: Store<'Playing' | 'Paused' | ...| null>.
- `instance.state.__.set('Paused')`: Atomic switch command.

### 4.2 Group Accessors (Collection)

Accessing a Group provides direct access to members, plus a **Collection Controller**.

- `instance.player.pos`: The shell of the TransformModel ($active - Store<boolean>, `enable` EventCallable<void>, `disable` EventCallable<void>, `toggle` EventCallable<void>).
- `instance.player.__.enable('render')`: Activates a specific member.
- `instance.player.__.disable('hp')`: Deactivates a specific member.
- `instance.player.__.toggle('hp')`: Toggles a specific member.
- `instance.player.__.all(boolean)`: Master switch.
- `instance.player.__.$current`: Store<Set<string>> (Set of active keys).

---

## 5. Implementation Strategy and Examples

### 5.1 Update `definitions.ts`

We must implement the overload logic.

```typescript
export const define = {
  // ... primitives ...

  /** Mutually Exclusive Variants (XOR) */
  union: (arg1: any, arg2?: any) => {
    // Shorthand: (defaultKey, variants)
    if (typeof arg1 === 'string' || arg1 === null) {
      return { kind: 'union' as const, initial: arg1, variants: arg2 };
    }
    // Full: ({ variants, initial })
    return { kind: 'union' as const, variants: arg1.variants, initial: arg1.initial };
  },

  /** Compositional Members (AND) */
  group: (arg1: any, arg2?: any) => {
    // Shorthand: (initialKeys, members)
    if (Array.isArray(arg1) || arg1 === null) {
      return { kind: 'group' as const, initial: arg1, members: arg2 };
    }
    // Full: ({ members, initial })
    return { kind: 'group' as const, members: arg1.members, initial: arg1.initial };
  },
};
```

### 5.2 Update `descriptor.ts`

The `analyzeModel` function must identify these new kinds in the `api` block.

- **Union:** treated as legacy `modeManagers` (now Union Managers). Calculates offsets for all variants.
- **Group:** treated as legacy `featureManagers` (now Group Managers). Calculates offsets for all members.

### 5.3 Update `factory.ts`

The `injectDependencies` method must be rewritten to support the `deps` / `sharedDeps` resolution strategy.

```typescript
function resolveDependency(reqName, childKey, config) {
  // 1. Check Specific (config.deps.ChildKey.DepName)
  if (config.deps?.[childKey]?.[reqName]) {
    return config.deps[childKey][reqName];
  }
  // 2. Check Shared (config.sharedDeps.DepName)
  if (config.sharedDeps?.[reqName]) {
    return config.sharedDeps[reqName];
  }
  return undefined;
}
```

---

## 6. Deprecations & Removals

1.  ❌ **REMOVE**: support of INJECTING `deps` from model blueprint. We CAN DEFINE `deps` in model config, but we don't inject them there (only in create).
2.  ✅ **ADD**: `define.union` with shorthands.
3.  ✅ **ADD**: `define.group` with shorthands.
