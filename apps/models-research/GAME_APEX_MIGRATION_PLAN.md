# Game Apex Migration Plan

## Executive Summary

This plan outlines the migration of the game feature from `apps/models-research/src/game` (using `@effector-model/core-experimental`) to a new standalone app `apps/game-apex` using the modern `@effector/model-apex` library.

## Table of Contents

1. [Current Implementation Analysis](#current-implementation-analysis)
2. [Core-Apex Library Capabilities](#core-apex-library-capabilities)
3. [Architecture Mapping](#architecture-mapping)
4. [New App Structure](#new-app-structure)
5. [Implementation Details](#implementation-details)
6. [Verification Strategy](#verification-strategy)

---

## 1. Current Implementation Analysis

### 1.1 Current Files

| File | Description |
|------|-------------|
| [`game/facets.ts`](apps/models-research/src/game/facets.ts) | Defines visualFacet with `$color` store |
| [`game/model.ts`](apps/models-research/src/game/model.ts) | Defines gameModel with variants (winning/losing/draw) |
| [`game/instance.ts`](apps/models-research/src/game/instance.ts) | Creates game and stats instances |
| [`stats/model.ts`](apps/models-research/src/stats/model.ts) | Stats model tracking losing time |
| [`app/GameDemo.tsx`](apps/models-research/src/app/GameDemo.tsx) | React UI component |

### 1.2 Current API Structure

```typescript
// Current API (core-experimental)
model({
  input: { $score: define.store<number>(0) },
  facets: { visual: visualFacet },
  variant: {
    source: (input) => input.$score,
    cases: { winning, losing, draw }
  },
  impl: { winning: ..., losing: ..., draw: ... }
})

// Instance creation
create(gameModel, { input: { $score } })
```

### 1.3 Current Behavior

- **Input**: External `$score` store (range: -100 to 100)
- **Variants**:
  - `winning`: score > 0 → green color
  - `losing`: score < 0 → red color (intensity based on absolute score)
  - `draw`: score === 0 → gray color
- **Derived State**:
  - `$intensity` (losing only): min(abs(score) * 5, 100)
  - `$dynamicRed` (losing only): rgba(255, 0, 0, opacity)
- **Stats**: Tracks total losing time via interval timer when in losing variant

---

## 2. Core-Apex Library Capabilities

### 2.1 Core Concepts

| Concept | Description |
|---------|-------------|
| **Props** | Input properties (store, event, effect, val, derived, array) |
| **Context** | Shared context between models |
| **Features** | Nested models (composition) |
| **Modes** | Mode groups with reactive cases (variant switching) |
| **Impl** | Implementation function for derived state |

### 2.2 Core-Apex API

```typescript
// Model definition
model({
  props?: { name: define.store(defaultValue) },
  context?: { ... },
  features?: { nestedModel: otherModel },
  modes?: {
    modeName: {
      source: (instance) => instance.prop | store,
      match?: (value) => 'case1' | 'case2',
      cases: { case1: caseModel, case2: caseModel }
    }
  },
  impl?: (instance, { context }) => { /* derived state */ }
})

// Instance creation
create({
  model: myModel,
  context?: { ... },
  props?: { prop: valueOrStore }
})
```

### 2.3 Key Differences from Core-Experimental

| Feature | Core-Experimental | Core-Apex |
|---------|-------------------|-----------|
| Facets | Explicit facet definitions | Replaced by `props` + `features` |
| Variant input | `source: (input) => store` | `source: (instance) => instance.prop | store` |
| Variant cases | `impl: { case: () => ({ facets }) }` | `cases: { case: model(...) }` with separate models |
| Instance creation | `create(model, { input })` | `create({ model, props })` |
| Lifecycle events | `.enter`/`.leave` properties | Automatic lifecycle with regions |

### 2.4 Lifecycle & Zombie Protection

- Mode cases have independent lifecycles
- Accessing inactive mode units throws errors (zombie protection)
- Automatic cleanup when switching modes
- `unsafeZombieAccess()` available for special cases

---

## 3. Architecture Mapping

### 3.1 Concept Mapping

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        CONCEPT MAPPING                                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  Core-Experimental              →              Core-Apex                    │
│  ──────────────────                            ──────────────────            │
│                                                                             │
│  model({ input })       →                     model({ props })              │
│  model({ facets })      →                     model({ props })              │
│  model({ variant })     →                     model({ modes })              │
│  model({ impl })        →                     model({ impl })               │
│  create(model, input)   →                     create({ model, props })      │
│                                                                             │
│  facet                  →                     Not needed (inline)           │
│  variant.enter/leave    →                     Automatic lifecycle           │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Game Model Transformation

```typescript
// BEFORE (core-experimental)
export const gameModel = model({
  input: {
    $score: define.store<number>(0),
  },
  facets: {
    visual: visualFacet,
  },
  variant: {
    source: (input: { $score: Store<number> }) => input.$score,
    cases: {
      winning: (score: number) => score > 0,
      losing: (score: number) => score < 0,
      draw: (score: number) => score === 0,
    },
  },
  impl: {
    winning: () => ({
      visual: { $color: define.store('green') },
    }),
    draw: () => ({
      visual: { $color: define.store('gray') },
    }),
    losing: ({ $score }: { $score: Store<number> }) => {
      const $intensity = $score.map((s) => Math.min(Math.abs(s) * 5, 100));
      const $dynamicRed = $intensity.map(
        (i) => `rgba(255, 0, 0, ${0.3 + i / 140})`
      );
      return {
        visual: { $color: $dynamicRed },
        $intensity,
      };
    },
  },
});

// AFTER (core-apex)
const visualFacetModel = model({
  props: {
    $color: define.store('gray'),
  },
});

const winningModel = model({
  props: {
    $color: define.store('green'),
  },
});

const losingModel = model({
  props: {
    $color: define.store('red'),
  },
  impl(instance) {
    const $intensity = instance.$color.map(() => 50); // From score
    const $dynamicRed = $intensity.map(
      (i) => `rgba(255, 0, 0, ${0.3 + i / 140})`
    );
    return {
      $color: $dynamicRed,
      $intensity,
    };
  },
});

export const gameModel = model({
  props: {
    $score: define.store(0),
  },
  modes: {
    state: {
      source: (instance) => instance.$score,
      cases: {
        winning: winningModel,
        losing: losingModel,
        draw: visualFacetModel, // as draw
      },
    },
  },
});
```

### 3.3 Stats Model Transformation

```typescript
// BEFORE (core-experimental)
export const statsModel = model({
  input: { game: gameModel },
  fn: ({ game }) => {
    const $totalLosingTime = createStore(0);
    const start = createEvent();
    const stop = createEvent();
    const { tick } = interval({ timeout: 1000, start, stop });

    sample({
      clock: game.variant.losing.enter as any,
      target: start,
    });

    sample({
      clock: game.variant.losing.leave as any,
      target: stop,
    });

    sample({
      clock: tick,
      source: $totalLosingTime,
      fn: (time) => time + 1,
      target: $totalLosingTime,
    });

    return { $totalLosingTime };
  },
});

// AFTER (core-apex)
export const statsModel = model({
  props: {
    $totalLosingTime: define.store(0),
  },
  features: {
    game: gameModel,
  },
  impl(instance, { context }) {
    // Access the game model's active mode through context or sample
    // The interval should start when game.modes.state === 'losing'
    // This needs to be wired differently since mode lifecycle is automatic
  },
});
```

---

## 4. New App Structure

### 4.1 Directory Tree

```
apps/
└── game-apex/
    ├── .babelrc
    ├── .gitignore
    ├── index.html
    ├── package.json
    ├── project.json
    ├── README.md
    ├── tsconfig.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    └── public/
        └── vite.svg
    └── src/
        ├── index.css
        ├── main.tsx
        ├── app/
        │   ├── App.tsx
        │   └── GameDemo.tsx
        └── game/
            ├── model.ts        # Main game model with modes
            ├── visual.ts       # Visual facet model
            ├── variants/       # Variant models
            │   ├── winning.ts
            │   ├── losing.ts
            │   └── draw.ts
            └── stats/
                └── model.ts    # Stats model (optional)
```

### 4.2 File Contents Overview

#### 4.2.1 `game/visual.ts`

```typescript
import { model, define } from '@effector/model-apex';

export const visualModel = model({
  props: {
    $color: define.store('gray'),
  },
});
```

#### 4.2.2 `game/variants/winning.ts`

```typescript
import { model, define } from '@effector/model-apex';

export const winningModel = model({
  props: {
    $color: define.store('green'),
  },
});
```

#### 4.2.3 `game/variants/losing.ts`

```typescript
import { model, define } from '@effector/model-apex';
import { createStore, sample } from 'effector';

export const losingModel = model({
  props: {
    $color: define.store('red'),
  },
  impl(instance, { context }) {
    // Access score from context
    const $intensity = context.$score.map((s: number) =>
      Math.min(Math.abs(s) * 5, 100)
    );
    const $dynamicRed = $intensity.map(
      (i: number) => `rgba(255, 0, 0, ${0.3 + i / 140})`
    );

    return {
      $color: $dynamicRed,
      $intensity,
    };
  },
});
```

#### 4.2.4 `game/variants/draw.ts`

```typescript
import { model, define } from '@effector/model-apex';

export const drawModel = model({
  props: {
    $color: define.store('gray'),
  },
});
```

#### 4.2.5 `game/model.ts`

```typescript
import { model, define } from '@effector/model-apex';
import { winningModel } from './variants/winning';
import { losingModel } from './variants/losing';
import { drawModel } from './variants/draw';
import type { Store } from 'effector';

// Context type for sharing score with variants
interface GameContext {
  $score: Store<number>;
}

export const gameModel = model<GameContext>({
  props: {
    $score: define.store(0),
  },
  modes: {
    state: {
      source: (instance) => instance.$score,
      match: (score: number) => {
        if (score > 0) return 'winning';
        if (score < 0) return 'losing';
        return 'draw';
      },
      cases: {
        winning: winningModel,
        losing: losingModel,
        draw: drawModel,
      },
    },
  },
});
```

#### 4.2.6 `game/instance.ts`

```typescript
import { createStore, createEvent, sample } from 'effector';
import { create } from '@effector/model-apex';
import { gameModel } from './model';

// External input
export const $score = createStore(0);
export const updateScore = createEvent<number>();
sample({ clock: updateScore, target: $score });

// Game instance
export const game = create({
  model: gameModel,
  context: { $score },
  props: { $score },
});
```

#### 4.2.7 `app/GameDemo.tsx`

```typescript
import { useUnit } from 'effector-react';
import { $score, updateScore, game } from '../game/instance';

export function GameDemo() {
  const [score, update] = useUnit([$score, updateScore]);
  const activeMode = useUnit((game as any).__activeMode?.state);
  const color = useUnit(game.modes.state[activeMode].$color);

  return (
    <div className="game-demo">
      {/* UI implementation */}
    </div>
  );
}
```

---

## 5. Implementation Details

### 5.1 Step-by-Step Implementation Plan

```mermaid
graph TD
    A[1. Create app structure] --> B[2. Configure build system]
    B --> C[3. Implement visual/base model]
    C --> D[4. Implement variant models]
    D --> E[5. Implement main game model with modes]
    E --> F[6. Create instance]
    F --> G[7. Implement UI component]
    G --> H[8. Implement stats model]
    H --> I[9. Test and verify]
    I --> J[10. Document and finalize]

    style A fill:#e1f5fe
    style I fill:#fff3e0
    style J fill:#e8f5e9
```

### 5.2 Detailed Implementation Steps

#### Step 1: Create App Structure

```bash
mkdir -p apps/game-apex/src/{app,game/{variants,stats},public}
# Copy configuration from models-research
# Modify paths and package name
```

#### Step 2: Configure Build System

Update [`vite.config.ts`](apps/game-apex/vite.config.ts):
- Change cache directory to `../../../node_modules/.vite/game-apex`
- Change build output to `../../../dist/apps/game-apex`

Update [`tsconfig.json`](apps/game-apex/tsconfig.json):
- Update path mapping: `"@effector/model-apex": ["../../packages/core-apex/index.ts"]`

Update [`package.json`](apps/game-apex/package.json):
```json
{
  "name": "@effector/model-game-apex-app",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "dependencies": {
    "effector": "^23.3.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react-swc": "latest",
    "vite": "latest",
    "vite-tsconfig-paths": "latest"
  }
}
```

#### Step 3: Implement Base Visual Model

Create [`game/visual.ts`](apps/game-apex/src/game/visual.ts):
- Simple model with `$color` prop
- Used as base for draw variant

#### Step 4: Implement Variant Models

Create [`game/variants/winning.ts`](apps/game-apex/src/game/variants/winning.ts):
- Fixed green color

Create [`game/variants/losing.ts`](apps/game-apex/src/game/variants/losing.ts):
- Dynamic red color based on score (from context)
- Derives `$intensity` store

Create [`game/variants/draw.ts`](apps/game-apex/src/game/variants/draw.ts):
- Fixed gray color

#### Step 5: Implement Main Game Model

Create [`game/model.ts`](apps/game-apex/src/game/model.ts):
- Define props: `$score`
- Define modes: `state` with three cases
- Custom match function to determine active case
- Pass score via context to variants

#### Step 6: Create Instance

Create [`game/instance.ts`](apps/game-apex/src/game/instance.ts):
- Create external `$score` store
- Create `updateScore` event
- Wire them together with sample
- Create game instance with context

#### Step 7: Implement UI Component

Create [`app/GameDemo.tsx`](apps/game-apex/src/app/GameDemo.tsx):
- Use `useUnit` to bind stores and events
- Access active mode and its properties
- Replicate original UI (slider, colored box, stats display)

#### Step 8: Implement Stats Model (Optional Enhancement)

The stats model needs special consideration because:

1. **Challenge**: Core-apex doesn't expose `.enter`/`.leave` events
2. **Solution**: Use `sample` on the mode state change

```typescript
import { model, define } from '@effector/model-apex';
import { sample, createStore, createEvent, interval } from 'effector';
import { gameModel } from '../model';

export const statsModel = model({
  props: {
    $totalLosingTime: define.store(0),
  },
  impl(instance, { context }) {
    const $isLosing = context.$modeState.map((m: string) => m === 'losing');

    const start = createEvent();
    const stop = createEvent();
    const { tick } = interval({ timeout: 1000, start, stop });

    sample({
      clock: $isLosing,
      filter: (isLosing) => isLosing,
      target: start,
    });

    sample({
      clock: $isLosing,
      filter: (isLosing) => !isLosing,
      target: stop,
    });

    sample({
      clock: tick,
      source: instance.$totalLosingTime,
      fn: (time) => time + 1,
      target: instance.$totalLosingTime,
    });

    return {
      $isLosing,
    };
  },
});
```

#### Step 9: Test and Verify

Create verification checklist:

| Test | Description |
|------|-------------|
| T1 | App builds without errors |
| T2 | App starts and renders GameDemo |
| T3 | Score slider works (-100 to 100) |
| T4 | Color changes correctly (green → gray → red) |
| T5 | Red intensity varies with negative score |
| T6 | Losing timer increments only in losing mode |
| T7 | Timer resets when switching modes |
| T8 | Console shows no warnings or errors |

#### Step 10: Document and Finalize

- Create [`README.md`](apps/game-apex/README.md) with:
  - Project description
  - Installation instructions
  - Development setup
- Update this migration plan with any deviations

### 5.3 Open Questions & Design Decisions

| Question | Proposed Solution |
|----------|-------------------|
| How to access active mode from UI? | Need to determine core-apex API for reading active mode |
| How to share score with variants? | Use context parameter in impl function |
| How to implement stats without enter/leave events? | Sample on mode state store changes |
| Should losing model be a feature of game? | No, it's a mode case, not a nested model |

---

## 6. Verification Strategy

### 6.1 Comparison Matrix

| Feature | Original | New Implementation | Status |
|---------|----------|-------------------|--------|
| Score input (-100 to 100) | ✅ External `$score` store | ✅ External `$score` store | - |
| Three variants (winning/losing/draw) | ✅ Based on score | ✅ Based on score | - |
| Green color for winning | ✅ Fixed green | ✅ Fixed green | - |
| Gray color for draw | ✅ Fixed gray | ✅ Fixed gray | - |
| Red intensity for losing | ✅ Dynamic based on |score| | ✅ Dynamic based on |score| | - |
| $intensity derived store | ✅ min(|score| * 5, 100) | ✅ min(|score| * 5, 100) | - |
| Losing time counter | ✅ Interval timer | ⚠️ Needs verification | TBD |
| Timer starts on losing enter | ✅ Via .enter event | ⚠️ Via sample on mode | TBD |
| Timer stops on losing leave | ✅ Via .leave event | ⚠️ Via sample on mode | TBD |
| UI color box | ✅ Shows active variant | ⚠️ Needs verification | TBD |
| Mode label display | ✅ Shows active variant | ⚠️ Needs verification | TBD |

### 6.2 Manual Testing Procedure

1. **Build Verification**
   ```bash
   cd apps/game-apex
   pnpm install
   pnpm build
   # Verify: No build errors
   ```

2. **Development Mode Verification**
   ```bash
   pnpm dev
   # Verify: App loads at http://localhost:5173
   ```

3. **Functional Testing**
   - Set score to 50 → Verify green color, no timer increment
   - Set score to 0 → Verify gray color, timer paused
   - Set score to -50 → Verify red color (medium intensity), timer starts
   - Set score to -100 → Verify red color (high intensity), timer increments
   - Move from -50 to 50 → Verify color change, timer stops

### 6.3 Automated Testing (Future)

Consider adding:
- Unit tests for model behavior
- Integration tests for mode switching
- Snapshot tests for UI components

---

## Appendix A: Configuration File Templates

### A.1 `package.json`

```json
{
  "name": "@effector/model-game-apex-app",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "effector": "^23.3.0",
    "effector-react": "^23.3.0"
  },
  "devDependencies": {
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "@vitejs/plugin-react-swc": "^3.0.0",
    "typescript": "^5.0.0",
    "vite": "^5.0.0",
    "vite-tsconfig-paths": "^4.0.0"
  }
}
```

### A.2 `vite.config.ts`

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  cacheDir: '../../../node_modules/.vite/game-apex',
  plugins: [tsconfigPaths(), react()],
  build: {
    outDir: '../../../dist/apps/game-apex',
    rollupOptions: {
      // Future-proofing for Rolldown
    },
  },
});
```

### A.3 `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "useDefineForClassFields": true,
    "lib": ["DOM", "DOM.Iterable", "ESNext"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": false,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "isolatedModules": false,
    "noEmit": true,
    "jsx": "react-jsx",
    "noErrorTruncation": true,
    "paths": {
      "@effector/model-apex": ["../../packages/core-apex/index.ts"]
    }
  },
  "include": ["src"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

---

## Appendix B: Core-Apex API Reference

### B.1 `model(config)`

Creates a model definition.

```typescript
model<Context = undefined>({
  props?: { [key: string]: Definition },
  context?: Context,
  features?: { [key: string]: Model },
  modes?: {
    [name: string]: {
      source: (instance) => Store<T> | T,
      match?: (value: T) => string,
      cases: { [caseName: string]: Model }
    }
  },
  impl?: (instance, { context }) => { [key: string]: any }
})
```

### B.2 `define`

Creates definition objects.

```typescript
define.store<T>(initial: T)
define.event<T>()
define.effect<P, D, F>()
define.val<T>(value: T)
define.derived<T>()
define.array<T>(initial: T[])
```

### B.3 `create(options)`

Creates a model instance.

```typescript
create({
  model: Model,
  context?: Context,
  props?: Partial<InferInstance<Model>>
})
```

### B.4 `override(flat)`

Creates nested overrides from flat path object.

```typescript
override({
  'a.b': value,
  'c': value
})
```

### B.5 `redefine(model, overrides)`

Creates a new model by overriding existing definitions.

```typescript
redefine(originalModel, {
  prop: define.store(newValue)
})
```

---

## Appendix C: Migration Checklist

- [ ] Create `apps/game-apex` directory structure
- [ ] Create `package.json` with correct dependencies
- [ ] Create `vite.config.ts` with correct paths
- [ ] Create `tsconfig.json` with path mapping
- [ ] Implement `game/visual.ts`
- [ ] Implement `game/variants/winning.ts`
- [ ] Implement `game/variants/losing.ts`
- [ ] Implement `game/variants/draw.ts`
- [ ] Implement `game/model.ts` with modes
- [ ] Implement `game/instance.ts`
- [ ] Implement `app/GameDemo.tsx`
- [ ] Implement `app/App.tsx`
- [ ] Implement `main.tsx`
- [ ] Create `index.html`
- [ ] Create `index.css` (copy from models-research)
- [ ] Build and verify
- [ ] Create `README.md`
- [ ] Update this plan with actual implementation notes

---

**Document Version**: 1.0
**Last Updated**: 2024-01-24
**Status**: Ready for Implementation
