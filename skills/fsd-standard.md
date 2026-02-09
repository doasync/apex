# Skill: Feature-Sliced Design (FSD) with Effector

## Layering Units

- **Shared**: Primitives, API clients, and common factories.
- **Entities**: The "Data Models" (e.g., `$user`, `$products`). They hold state but no complex business rules.
- **Features**: User actions (e.g., `AddToCart`, `Login`). This is where the "Work" happens.
- **Widgets**: Composition of entities and features into UI blocks.

## Public API (The Index)

Every slice must expose a clear public API via `index.ts`.

- **Exposed**: Events and Stores.
- **Hidden**: Internal effects, implementation details, and intermediate stores.

## Cross-Slice Communication

Never allow Slice A to mutate Slice B's stores directly.

- **Pattern**: Slice A exposes an Event `somethingHappened`. Slice B reacts to that event using `sample`.
