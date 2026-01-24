
// ============================================================================
// COLLISION SYSTEM
// ============================================================================

/**
 * Overlap - Computes the intersection of keys between two object types.
 * Used to detect name collisions between different configuration sections.
 *
 * @template A - First object type.
 * @template B - Second object type.
 * @returns The intersection of keyof A and keyof B, or never if no overlap.
 */
export type Overlap<A, B> = keyof A & keyof B;

/**
 * CheckCollision3 - Validates that three configuration sections (Props, Features, Modes)
 * do not have any name collisions between them.
 *
 * Checks:
 * 1. Props vs Features collision
 * 2. Props vs Modes collision
 * 3. Features vs Modes collision
 *
 * @template A - Props type (Record<string, Definition>).
 * @template B - Features type (Record<string, Model>).
 * @template C - Modes type (Record<string, any>).
 * @returns unknown if no collisions detected, otherwise CollisionDetected with error message.
 */
export type CheckCollision3<A, B, C> =
  Overlap<A, B> extends never
    ? Overlap<A, C> extends never
      ? Overlap<B, C> extends never
        ? unknown
        : CollisionDetected<
            `⛔ CONFIG ERROR: Feature name '${Overlap<B, C> & string}' collides with a Mode Group name.`
          >
      : CollisionDetected<
          `⛔ CONFIG ERROR: Prop name '${Overlap<A, C> & string}' collides with a Mode Group name.`
        >
    : CollisionDetected<
        `⛔ CONFIG ERROR: Prop name '${Overlap<A, B> & string}' collides with a Feature name.`
      >;

/**
 * CollisionDetected - Error type used when a name collision is detected.
 *
 * Creates an error object type with a descriptive message property that,
 * when a collision occurs, locks the type system to prevent compilation.
 *
 * @template Msg - The error message to display.
 */
export type CollisionDetected<Msg extends string> = {
  [K in Msg]: 'NAME COLLISION DETECTED';
} & { __LOCK__: never };

/**
 * ValidateResult - Validates that the Result returned by a model's impl function
 * does not collide with any keys in the scope (Props, Features, Modes).
 *
 * @template Result - The Result type from the impl function.
 * @template Scope - The inferred scope type (Props + Features + Modes).
 * @returns Result if no collision detected, otherwise CollisionDetected with error message.
 */
export type ValidateResult<Result, Scope> =
  Overlap<Result, Scope> extends never
    ? Result
    : CollisionDetected<
        `⛔ RETURN ERROR: Result key '${Overlap<Result, Scope> & string}' collides with Scope (Prop/Feature/Mode).`
      >;

/**
 * ValidateConfig - Validates that the configuration for a model has no collisions
 * between Props, Features, and Modes.
 *
 * This type is used as a constraint on the model configuration to ensure
 * type safety at configuration time.
 *
 * @template Props - Props type (Record<string, Definition>).
 * @template Features - Features type (Record<string, Model>).
 * @template Modes - Modes type (Record<string, any>).
 * @returns The result of CheckCollision3 (unknown or CollisionDetected).
 */
export type ValidateConfig<Props, Features, Modes> = CheckCollision3<
  Props,
  Features,
  Modes
>;
