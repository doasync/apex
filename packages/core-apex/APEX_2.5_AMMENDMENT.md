This document incorporates the Unified Structural Definition, the removal of top-level feature/mode blocks, and the flexible `define.enum` signatures with dependency injection support.

---

# Preparing for Apex 3.0 Architecture

**Status:** PROPOSAL
**Date:** Oct 2023
**Version:** 2.5.0
**Target:** Simplify model composition by treating Features and Enums as first-class citizens of the API definition.

---

## Executive Summary

Apex v3.0 removes the artificial distinction between "Properties" (stores/events), "Features" (nested models), and "Modes" (mutually exclusive models). Instead, it adopts a **Unified Structural Definition**.

The `features` and `modes` configuration blocks are **REMOVED**. Instead, Models and Enums are defined directly within the `api` block alongside primitives. This creates a fractal architecture where a model's API structurally represents its capabilities, resembling a "Struct of Structs" or "Struct of Enums" (Algebraic Data Types).

---

## 1. New Primitive: `define.enum` (Closed Sum Types)

We introduce `define.enum` to define a schema for mutually exclusive variants. This aligns with Rust's `enum` holding data variants. It supports three signatures to handle default states and shared dependencies.

### 1.1 Signature Definitions

The `define.enum` function is overloaded to support shorthand and full configuration.

```typescript
type EnumCase = ModelBlueprint | { model: ModelBlueprint; deps?: Record<string, any> };

// Signature A: Full Configuration (With shared deps and explicit default)
define.enum({
  cases: Record<string, EnumCase>;
  deps?: Record<string, any>; // Dependencies injected into ALL cases
  defaultKey?: string;        // Initial active variant
});

// Signature B: Shorthand with Default
define.enum(defaultKey: string, cases: Record<string, EnumCase>);

// Signature C: Shorthand without Default (Starts as null)
define.enum(defaultKey: null, cases: Record<string, EnumCase>);
```

### 1.2 Usage Examples

```typescript
// 1. Complex Enum with shared logger
const AuthModes = define.enum({
  cases: {
    login: LoginModel,
    register: {
      model: RegisterModel,
      deps: { analytics: AnalyticsService }, // Case-specific dep
    },
  },
  deps: { logger: Logger.api }, // Shared dep for login AND register
  defaultKey: 'login',
});

// 2. Simple Shorthand
const TabModes = define.enum('home', {
  home: HomeModel,
  settings: SettingsModel,
});
```

---

## 2. Models as First-Class Properties (Features)

Any `ModelBlueprint` assigned to a key in `api` is treated as a **Nested Feature**.

### 2.1 Static Features (Standard Composition)

```typescript
const PassengerModel = model({
  api: {
    // Implicitly creates an instance of PaymentModel
    // Binds its lifecycle to PassengerModel
    payment: PaymentModel,
  },
});
```

### 2.2 Configurable Features (Dynamic/Reactive)

We support modifiers on the Blueprint to configure lifecycle behavior before instantiation.

```typescript
const PassengerModel = model({
  api: {
    // Feature disabled by default.
    // Accessor: instance.logger (Active Defense throws if accessed while disabled)
    // Control: instance.logger.__.enable()
    logger: LoggerModel.active(false),
  },
});
```

---

## 3. Unified Accessor Behavior

The structure of the `api` definition maps 1:1 to the runtime instance structure.

### 3.1 Feature Access

```typescript
// definition
api: {
  payment: PaymentModel;
}

// usage
instance.payment.pay(); // Access API
instance.payment.__.disable(); // Access Lifecycle
```

### 3.2 Enum Access

An Enum defined in the `api` creates a **Switchboard Property**.

```typescript
// definition
api: {
  doc: define.enum('Passport', { Passport, IdCard });
}

// usage
instance.doc.Passport; // Access specific variant Shell
instance.doc.__.$current; // Read active tag ('Passport' | 'IdCard')
instance.doc.__.set('IdCard'); // Switch variant
```

---

## 4. Deprecations & Removals

1.  ❌ **REMOVE**: `features: { ... }` block in `model()` configuration.
2.  ❌ **REMOVE**: `modes: { ... }` block in `model()` configuration.
3.  ✅ **ADD**: Recursive analysis in `analyzeModel` to handle `UnitKind = 'model' | 'enum'` within the `props` map.

---

## 5. Implementation Strategy

To implement this logic, the core engine files must be updated.

### 5.1 Update `definitions.ts`

Add the overloaded `enum` definition.

```typescript
export const define = {
  // ... existing ...

  enum: (arg1: any, arg2?: any) => {
    // Case A: Full Config Object
    if (typeof arg1 === 'object' && arg1 !== null && 'cases' in arg1) {
      return {
        kind: 'enum' as const,
        cases: arg1.cases,
        deps: arg1.deps,
        defaultKey: arg1.defaultKey ?? null,
      };
    }

    // Case B/C: Shorthand (key, cases)
    return {
      kind: 'enum' as const,
      defaultKey: arg1, // string or null
      cases: arg2,
    };
  },
};
```

### 5.2 Update `descriptor.ts` (`analyzeModel`)

Instead of iterating over separate `features` and `modes` blocks:

1.  Iterate **ONLY** over `config.api`.
2.  If `prop.kind === 'model'`:
    - Mark as Feature.
    - Calculate offset recursively based on the child model's descriptor.
3.  If `prop.kind === 'enum'`:
    - Mark as Mode Group.
    - Calculate offsets for _all_ cases in the enum.
    - Store metadata about default keys and dependencies.

### 5.3 Update `factory.ts` (`materializeApi`)

The logic for instantiating children moves into the main materialization loop.

```typescript
private materializeApi(modelDef, ctx, offset, ctrl) {
  const desc = modelDef.$descriptor;

  for (const key in desc.props) {
    const prop = desc.props[key];
    const absOffset = offset + prop.offset;

    if (prop.kind === 'model') {
       // Recursively materialize the Child Model Feature
       const childCtrl = new LifecycleCtrl(`${ctrl.name}.${key}`, ...);
       ctrl.addChild(childCtrl);
       this.materializeModel(prop.model, ctx, absOffset, childCtrl);
    }
    else if (prop.kind === 'enum') {
       // Create Mode Manager
       const modeManager = this.createModeManager(key, prop, absOffset, ctx, ctrl);

       // Materialize all variants
       for (const caseName in prop.cases) {
          // ... materialize variant shells ...
          // ... inject prop.deps into variants ...
       }
    }
    else {
       // Materialize Primitive
       this.createPrimitiveUnit(prop, absOffset, ctx, ctrl);
    }
  }
}
```

---

## 6. Summary Example

```typescript
// definition/document.ts
const Passport = model({ ... });
const IdCard = model({ ... });

// 1. Enum Definition
export const DocumentEnum = define.enum({
  cases: { Passport, IdCard },
  defaultKey: 'Passport'
});

// main.ts
const PassengerFeature = model({
  // 2. Unified Structural API
  api: {
    // Primitives
    $name: define.store(''),

    // Enums (Modes)
    doc: DocumentEnum,

    // Features (Static)
    payment: PaymentModel,

    // Features (Configured)
    logger: LoggerModel.active(false)
  },

  setup: ({ api }) => {
    // 3. Unified Access
    api.doc.__.set('IdCard');
    api.payment.process();
    api.logger.__.enable();
  }
});
```
