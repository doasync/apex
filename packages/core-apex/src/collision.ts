// ============================================================================
// COLLISION SYSTEM
// ============================================================================

/**
 * Overlap - Computes the intersection of keys between two object types.
 * Used to detect name collisions between different configuration sections.
 *
 * @remarks
 * This is a generic type utility that works with any object types. It is
 * compatible with both v1.x and v2.0 model configurations.
 *
 * For v2.0, the API and deps sections can contain nested models
 * (`Record<string, AnyModel | UnitDefinition>`), but collision detection
 * only checks the top-level property names, not the nested contents.
 *
 * @template A - First object type.
 * @template B - Second object type.
 * @returns The intersection of keyof A and keyof B, or never if no overlap.
 *
 * @example
 * ```ts
 * type Collision = Overlap<{ a: 1; b: 2 }, { b: 3; c: 4 }>; // 'b'
 * type NoCollision = Overlap<{ a: 1 }, { b: 2 }>; // never
 * ```
 */
export type Overlap<A, B> = keyof A & keyof B;

/**
 * CheckCollision3 - Validates that three configuration sections (API, Features, Modes)
 * do not have any name collisions between them.
 *
 * @remarks
 * **v2.0 Compatibility:**
 * - Works with v2.0 kind strings: 'store', 'event', 'action', 'effect'
 * - Handles nested models in `api` and `deps` (collision is on property names, not nested content)
 * - Direction-based rules ('in' vs 'bi') do not apply to name collisions - all name conflicts are errors
 *
 * **Collision Checks:**
 * 1. API vs Features collision
 * 2. API vs Modes collision
 * 3. Features vs Modes collision
 *
 * **Nested Models:**
 * When a model contains nested models in its `api` or `deps`, the collision
 * detection checks the property names that reference those models. The nested
 * model's own properties are not checked for collisions because they are
 * accessed via the parent property (e.g., `instance.logger.$log`).
 *
 * @template A - API type (Record<string, Definition | AnyModel>).
 * @template B - Features type (Record<string, Model | FeatureDefinition>).
 * @template C - Modes type (Record<string, ModeGroup>).
 * @returns unknown if no collisions detected, otherwise CollisionDetected with error message.
 *
 * @example
 * ```ts
 * // Valid: No collisions
 * type ValidConfig = CheckCollision3<
 *   { $count: DefStore<number> },
 *   { logger: Model },
 *   { state: ModeGroup }
 * >; // unknown (no error)
 *
 * // Invalid: Collision between API and Features
 * type InvalidConfig = CheckCollision3<
 *   { logger: DefStore<string> },
 *   { logger: Model },
 *   {}
 * >; // CollisionDetected<"⛔ CONFIG ERROR: API name 'logger' collides with a Feature name.">
 * ```
 */
export type CheckCollision3<A, B, C> =
  Overlap<A, B> extends never
    ? Overlap<A, C> extends never
      ? Overlap<B, C> extends never
        ? unknown
        : CollisionDetected<`⛔ CONFIG ERROR: Feature name '${Overlap<B, C> & string}' collides with a Mode Group name.`>
      : CollisionDetected<`⛔ CONFIG ERROR: API name '${Overlap<A, C> & string}' collides with a Mode Group name.`>
    : CollisionDetected<`⛔ CONFIG ERROR: API name '${Overlap<A, B> & string}' collides with a Feature name.`>;

/**
 * CollisionDetected - Error type used when a name collision is detected.
 *
 * @remarks
 * Creates an error object type with a descriptive message property that,
 * when a collision occurs, locks the type system to prevent compilation.
 *
 * This type is used by the collision detection system to provide compile-time
 * error messages when name conflicts are detected in model configurations.
 *
 * **Error Lock Mechanism:**
 * The `__LOCK__: never` property ensures that any type extending
 * CollisionDetected cannot be used without resolving the collision first.
 *
 * @template Msg - The error message to display.
 *
 * @example
 * ```ts
 * type Error = CollisionDetected<'Name collision detected'>;
 * // Error: Type 'Error' is not assignable to type 'never'
 * ```
 */
export type CollisionDetected<Msg extends string> = {
  [K in Msg]: 'NAME COLLISION DETECTED';
} & { __LOCK__: never };

/**
 * ValidateResult - Validates that the Result returned by a model's impl function
 * does not collide with any keys in the scope (API, Features, Modes).
 *
 * @remarks
 * **v2.0 Compatibility:**
 * - Works with v2.0 setup function (renamed from impl)
 * - Validates that the returned result doesn't conflict with any existing keys
 * - Applies to both direct definitions and nested model references
 *
 * This ensures that the model's implementation cannot return properties that
 * would shadow or conflict with the model's configured API, Features, or Modes.
 *
 * @template Result - The Result type from the impl/setup function.
 * @template Scope - The inferred scope type (API + Features + Modes).
 * @returns Result if no collision detected, otherwise CollisionDetected with error message.
 *
 * @example
 * ```ts
 * // Valid: Result doesn't collide with scope
 * type ValidResult = ValidateResult<
 *   { computed: number },
 *   { $count: Store<number>; logger: Model }
 * >; // { computed: number }
 *
 * // Invalid: Result collides with scope
 * type InvalidResult = ValidateResult<
 *   { $count: number },
 *   { $count: Store<number> }
 * >; // CollisionDetected<"⛔ RETURN ERROR: Result key '$count' collides with Scope...">
 * ```
 */
export type ValidateResult<Result, Scope> =
  Overlap<Result, Scope> extends never
    ? Result
    : CollisionDetected<`⛔ RETURN ERROR: Result key '${Overlap<Result, Scope> & string}' collides with Scope (Prop/Feature/Mode).`>;

/**
 * ValidateConfig - Validates that the configuration for a model has no collisions
 * between API, Features, and Modes.
 *
 * @remarks
 * **v2.0 Compatibility:**
 * - Works with v2.0 kind strings ('store', 'event', 'action', 'effect')
 * - Supports nested models in `api` and `deps` (collision is on property names)
 * - Direction ('in'/'bi') does not affect collision behavior - all name conflicts are errors
 *
 * This type is used as a constraint on the model configuration to ensure
 * type safety at configuration time. It is applied as a type parameter constraint
 * in the `model()` function to catch collisions at compile time.
 *
 * **How It Works:**
 * - Used as: `config: ModelConfig<...> & ValidateConfig<Props, Features, Modes>`
 * - If there's a collision, the type becomes `CollisionDetected<Msg>`
 * - The `__LOCK__: never` property prevents the config from being accepted
 *
 * @template Props - API type (Record<string, Definition | AnyModel>).
 *   For v2.0: Can contain both UnitDefinition and nested AnyModel references.
 * @template Features - Features type (Record<string, Model | FeatureDefinition>).
 * @template Modes - Modes type (Record<string, ModeGroup>).
 * @returns The result of CheckCollision3 (unknown or CollisionDetected).
 *
 * @example
 * ```ts
 * // Valid configuration - no collisions
 * const validConfig: ValidateConfig<
 *   { $count: UnitDefinition<number> },
 *   { logger: Model },
 *   { state: ModeGroup }
 * > = {};
 *
 * // Invalid configuration - API/Features collision (caught at compile time)
 * const invalidConfig: ValidateConfig<
 *   { logger: UnitDefinition<string> },
 *   { logger: Model },
 *   {}
 * >; // Type error: CollisionDetected<"...API name 'logger' collides with a Feature name.">
 * ```
 */
export type ValidateConfig<Props, Features, Modes> = CheckCollision3<Props, Features, Modes>;
