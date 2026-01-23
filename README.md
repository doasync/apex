# 🏛️ Effector Model: Harvard Architecture Implementation

A high-performance state management core built on [Effector](https://effector.dev). This implementation applies **Harvard Architecture** principles to reactive business logic, strictly separating **Instructions** (model definition) from **Data** (memory instances).

---

### 🚀 Key Features

1.  **AOT (Ahead-of-Time) Analysis:**
    - The entire structure (`props`, `features`, `modes`) is statically analyzed once during definition.
    - The engine generates a flat memory map (integer offsets) and an optimized `AccessorClass` for instant field retrieval.

2.  **Flat Memory Layout:**
    - A model instance is a **single flat array** (`Array(totalSize)`).
    - All stores, events, and effects—even those deeply nested—are stored in this array.
    - Field access is **O(1)** via direct array index lookups.

3.  **Lifecycle Modes:**
    - Memory for all possible modes is allocated statically upfront (concatenation strategy).
    - Logic links (`sample`, `watch`, etc.) are mounted dynamically on entry using `createNode` / `withRegion`.
    - Logic is completely unmounted (`clearNode`) and state is reset to `default` upon exit.

4.  **Type Safety & DX:**
    - Full TypeScript inference for complex nested structures.
    - **Compile-time** collision detection (e.g., preventing a feature from sharing a name with a prop).
    - The `override` utility provides path-based dependency injection with full string autocomplete (e.g., `'features.engine.$rpm'`).

---

### 📚 Terminology (The "Device" Metaphor)

Models are treated as complex devices or mechanisms:

- **`props` (I/O):** Basic primitives (stores, events) that define the model's external interface.
- **`features` (Components):** Nested models (Static Composition). Physically, their memory is "squashed" into the parent's flat array.
- **`modes` (Operational States):** Mutually exclusive logic contexts (e.g., `Idle` vs. `Combat`). Logic lives only while the mode is active.
- **`impl` (The Wiring):** The function that binds everything together. It receives a flattened `scope` containing all available units.

---

### 💻 Usage Example

```
// EXTERNAL DEPENDENCIES (Context)
const loggerFx = createEffect(async (msg: string) => {
  console.log(`[Cockpit Radio]: ${msg}`);
});

// ============================================================================
// 1. STATIC FEATURES
// ============================================================================

const PersonFeature = model({
  props: {
    $name: define.store('Anonymous'),
    $wallet: define.store(0),
    employer: define.val('Unknown'),
  },
});

const PilotFeature = model({
  props: {
    $totalFlights: define.store(0),
    incFlights: define.event(),
  },
  impl: (scope) => {
    sample({
      clock: scope.incFlights,
      source: scope.$totalFlights,
      fn: (total) => total + 1,
      target: scope.$totalFlights,
    });
  },
});

// ============================================================================
// 2. DYNAMIC MODES
// ============================================================================

const FlightMode = model({
  props: {
    $altitude: define.store(0),
    land: define.event<void>(), // Landing only possible here
  },
  impl: (scope) => {
    return {
      $isAtCruise: scope.$altitude.map((a) => a > 10000),
    };
  },
});

const GroundMode = model({
  props: {
    $fuelLevel: define.store(100),
    refuel: define.event<number>(),
    takeOff: define.event<void>(), // Takeoff only possible from ground
    getPaid: define.event<void>(),
  },
  impl: (scope) => {
    sample({
      clock: scope.refuel,
      source: scope.$fuelLevel,
      fn: (level, add) => Math.min(level + add, 100),
      target: scope.$fuelLevel,
    });
  },
});

// ============================================================================
// 3. MAIN MODEL
// ============================================================================

const BoeingPilot = model({
  context: {
    radioFx: define.effect<string, void>(),
    $flyRate: define.store(500),
  },

  props: {
    $isFlying: define.store(false),
    reportStatus: define.event<void>(),
  },

  features: {
    // Redefine default employer for this composition
    person: redefine(PersonFeature, { employer: 'Boeing' }),
    pilot: PilotFeature,
  },

  modes: {
    operation: {
      source: (scope) => scope.$isFlying,
      match: (isFlying) => (isFlying ? 'flight' : 'ground'),
      cases: {
        flight: FlightMode,
        ground: GroundMode,
      },
    },
  },

  impl: (scope, { context }) => {
    const $pendingPayout = createStore(0);

    // --- Mode Switching Logic ---

    // Takeoff (from GroundMode)
    sample({
      clock: scope.operation.ground.takeOff,
      fn: () => true,
      target: [scope.$isFlying, scope.pilot.incFlights],
    });

    // Land (from FlightMode)
    sample({
      clock: scope.operation.flight.land,
      fn: () => false,
      target: scope.$isFlying,
    });

    // --- Economy ---

    // Accrue pay per flight
    sample({
      clock: scope.pilot.incFlights,
      source: { current: $pendingPayout, rate: context.$flyRate },
      fn: ({ current, rate }) => current + rate,
      target: $pendingPayout,
    });

    // Payout (Only in GroundMode)
    sample({
      clock: scope.operation.ground.getPaid,
      source: { wallet: scope.person.$wallet, accrued: $pendingPayout },
      fn: ({ wallet, accrued }) => wallet + accrued,
      target: scope.person.$wallet,
    });

    // Reset debt after payout using built-in reinit
    sample({
      clock: scope.operation.ground.getPaid,
      target: ($pendingPayout as any).reinit,
    });

    // --- Reporting (Context Usage) ---

    sample({
      clock: scope.reportStatus,
      source: {
        isFlying: scope.$isFlying,
        name: scope.person.$name,
        payout: $pendingPayout,
        // Safe access to mode data (returns default if inactive)
        altitude: scope.operation.flight.$altitude,
        fuelLevel: scope.operation.ground.$fuelLevel,
      },
      fn: (state) => {
        const message = state.isFlying
          ? `In Flight at ${state.altitude}m`
          : `On Ground (Fuel: ${state.fuelLevel}%)`;
        return `Report for ${state.name} (${scope.person.employer}): ${state}. Pending Pay: ${state.payout}$`;
      },
      target: context.radioFX,
    });

    return {
      $pendingPayout,
    };
  },
});

// ============================================================================
// 4. INSTANTIATION
// ============================================================================

const captainPilot = create({
  model: BoeingPilot,
  context: {
    radioFx: loggerFx,
    $flyRate: createStore(1500),
  },
  props: override({
    'person.$name': createStore('Captain Maverick'),
  }),
});

// --- SCENARIO ---

// 1. On Ground. Check redefined employer and defaults.
captainPilot.reportStatus();
// [Cockpit Radio]: Report for Captain Maverick (Boeing): On Ground (Fuel: 100%). Pending Pay: 0$

// 2. Refuel and Takeoff
captainPilot.operation.ground.refuel(10); // Ignored (full)
captainPilot.operation.ground.takeOff();

// 3. Airborne. Try ground operations (should fail/do nothing)
captainPilot.operation.ground.refuel(10); // Logic unmounted!

// 4. Gain altitude
// @ts-expect-error: setState for demo purposes
captainPilot.operation.flight.$altitude.setState(12000);
captainPilot.reportStatus();
// [Cockpit Radio]: Report for Captain Maverick (Boeing): In Flight at 12000m. Pending Pay: 1500$

// 5. Land
captainPilot.operation.flight.land();

// 6. Get Paid
captainPilot.operation.ground.getPaid();
// (Check state via console.log in real app)

```
