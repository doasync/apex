# Architecture Decision Log

## ADR-001: Initial Strategic Pivot

**Date:** 2026-01-20
**Status:** Accepted
**Context:**

- Previous attempt forced standard Effector `combine` to work with Mutable Array pattern
- Test TC-012 fails: Global cart button not showing when cart has items
- Root cause: `.getState()` used imperatively in reactive `.map()` in `cart.ts`

**Decision:**
Moving from `combine`-based lenses to Offset-based Subscription System. The Lens must not just point to an offset; it must provide a subscription mechanism that allows React to listen to _that specific slot_ in the array.

**Consequences:**

- Team Alpha will implement `subscribeToOffset(index)` in lens.ts
- Team Beta will update React hooks to utilize new subscription mechanisms
- O(1) access maintained via fixed array indices

## ADR-002: [Leave placeholder for future decisions]
