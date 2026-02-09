# Skill: Kinetic Modeling with Effector

## Core Philosophy

Logic is a Directed Acyclic Graph (DAG). We don't "do" things; we connect "impulses" to "targets" via "orchestrators."

## The Master Operator: `sample`

`sample` is the only way to orchestrate logic.

- **Clock**: The trigger. (e.g., `formSubmitted`)
- **Source**: The state needed. (e.g., `$formValues`)
- **Filter**: The gatekeeper. (e.g., `$isValid`)
- **Fn**: The transformer. Pure data mapping.
- **Target**: The destination. (e.g., `submitFx` or another Store)

## Forbidden Patterns

- **Imperative Setters**: Never expose `set$Store`. Use Events.
- **`.getState()`**: Forbidden in handlers. Use `sample({ source: $store })`.
- **`useEffect` logic**: If data depends on other data, use `combine` or `sample`. Do not sync in React.
- **`guard`/`forward`**: Legacy. Always use `sample`.

## Best Practices

- **Atomic Stores**: Prefer many small stores over one giant object.
- **Derived State**: Use `.map()` and `combine()` aggressively to keep the source of truth minimal.
- **Factories**: Use `@withease/factories` for repeatable logic (e.g., `createPagination`).
