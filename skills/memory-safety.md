# Skill: Memory Safety & Performance

## The Subscription Rule

Every "hanging" subscription (`.watch`, `.on`, or manual DOM listeners) is a potential leak.

## Boundary Safety

When crossing into non-Effector territory (e.g., `setTimeout`, `window.addEventListener`), you MUST use `scopeBind` to maintain the execution context for SSR and testing.

## Leak Detection Workflow

1. **Model Tests**: Use `leak-detector.ts` to wrap model creation/destruction cycles.
2. **Subscription Cleanup**: If a factory creates units dynamically, ensure they are destroyed or scoped to the parent.
3. **React Optimization**:
   - Use `useUnit` for bulk subscriptions.
   - Use `useStoreMap` to subscribe to a specific key in a large object store.
   - Use `useList` for large arrays to avoid O(N) re-renders.

## Testing for Leaks

Always run tests with `leak-detector.ts` assertions. If the "Heap Growth" exceeds the threshold, use `memlab` to find the retained closure.
