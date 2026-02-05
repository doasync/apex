# Apex v2.0 Test Implementation Guide: Engine & Lifecycle

**Status:** APPROVED
**Date:** Oct 2023
**Related:** ARCHITECTURE_RESOLUTION_V2_FINAL.md

---

## 1. Universal Setup & Instantiation

The transition to `create()` requires updating all tests that used legacy instantiation methods.

### 1.1 Immediate Setup Verification

Tests should now verify that `setup()` logic is executed immediately upon calling `create()` for top-level models.

```typescript
test('should execute setup immediately', () => {
  let setupCalled = false;
  const MyModel = model({
    setup: () => {
      setupCalled = true;
    },
  });

  const instance = create(MyModel);
  expect(setupCalled).toBe(true);
  expect(instance.$active.getState()).toBe(true);
});
```

### 1.2 The `isActive` Option

Verify that models can be created in a disabled state if explicitly requested.

```typescript
test('should create model in disabled state', () => {
  const MyModel = model({
    setup: () => {
      /* ... */
    },
  });
  const instance = create(MyModel, { isActive: false });

  expect(instance.$active.getState()).toBe(false);
});
```

---

## 2. Mode Group & Case Testing

Mode groups must be tested using the property-based accessor patterns.

### 2.1 Atomic Transitions

Verify that mode switching triggers the atomic transition sequence without double-triggering events.

```typescript
test('should perform atomic transition', () => {
  const log: string[] = [];
  const CaseA = model({ setup: () => log.push('A') });
  const CaseB = model({ setup: () => log.push('B') });

  const App = model({
    modes: { nav: { a: CaseA, b: CaseB } },
  });

  const app = create(App);

  // Transition to A
  app.nav.a.enable();
  expect(app.nav.$current.getState()).toBe('a');
  expect(log).toEqual(['A']);

  // Transition to B
  app.nav.b.enable();
  expect(log).toEqual(['A', 'B']); // No re-triggering of A setup
});
```

### 2.2 Property Visibility (Public vs Private)

Tests should verify that internal control units (like `enable` on a case) are protected in the public instance but available in the setup context.

---

## 3. Ownership & Lifecycle Visibility

### 3.1 `$active` writability

Verify that `$active` can only be updated within its own `setup`.

```typescript
test('should only allow local $active updates', () => {
  const MyModel = model({
    setup: (ctx) => {
      // In setup, this should be valid (writable)
      ctx.$active.setState(false);
    },
  });

  const instance = create(MyModel);
  // instance.$active should be a Read-only Store type here
});
```

### 3.2 Logic Evaporation (Z-State)

Verify that subscriptions and nodes are physically removed when an instance is disabled.

```typescript
test('should evaporate logic on disable', () => {
  let triggerCount = 0;
  const trigger = createEvent();

  const MyModel = model({
    setup: () => {
      sample({ clock: trigger, fn: () => triggerCount++ });
    },
  });

  const instance = create(MyModel);
  trigger(); // triggerCount = 1

  instance.disable();
  trigger();
  expect(triggerCount).toBe(1); // Subscription was destroyed
});
```

---

## 4. Generic Specialization

Ensure `mapGeneric` works correctly with the new `create()` engine.

```typescript
test('should specialize generic blueprint', () => {
  const Template = model({
    api: { $data: define.store<Generic<'T'>>(null) },
  }).mapGeneric({ $data: define.type('T') });

  const Specialized = Template.use<string>(); // Blueprint specialization
  const instance = create(Specialized);

  // Verify inferred type is string
});
```

---

## 5. Summary Checklist for Test Migration

- [ ] Replace all `Model.use()` with `create(Model)`.
- [ ] Update expectations: `setup` runs on `create()`, not `.enable()`.
- [ ] Update Mode tests to use `group.$current` and `case.enable()`.
- [ ] Assert that `instance.nav.a.enable()` fails if called on an instance not owned by the current scope.
- [ ] Ensure `UNREACHABLE` state is tested for all public units after `disable()`.
- [ ] **NO AS ANY**: All test utility helpers must be strictly typed.
