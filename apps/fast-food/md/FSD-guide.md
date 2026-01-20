# Guide to Feature-Sliced Design (FSD)

### A Comprehensive Guide for Senior Engineers and Architects

**Abstract:** This document presents a deep, analytical exploration of the
Feature-Sliced Design (FSD) methodology. It is intended for senior software
engineers, technical leads, and architects who are evaluating, implementing, or
refining architectural strategies for complex frontend applications. Moving
beyond a simple recitation of rules, this treatise deconstructs the core
philosophy of FSD, examining the "why" behind its structure, the trade-offs
inherent in its design, and the profound impact it has on a project's
lifecycle—from development and testing to long-term maintenance and team
scalability. We will conduct a comparative analysis with other architectural
paradigms, delve into the nuanced application of its core components (Layers,
Slices, Segments), and provide strategic guidance for migration, governance, and
fostering an FSD-centric engineering culture.

---

## **Part I: The Philosophical and Theoretical Foundations of FSD**

Before delving into the prescriptive rules of Feature-Sliced Design, it is
imperative to understand the theoretical underpinnings and the problems it aims
to solve. FSD is not merely a folder structure; it is a comprehensive system for
managing complexity in software development.

### **Chapter 1: The Core Problem - Managing Uncontrolled Growth and Cognitive Load**

Every long-lived software project grapples with entropy. As features are added,
teams change, and requirements evolve, the codebase tends toward a state of high
coupling and low cohesion, often referred to as a "Big Ball of Mud." FSD is a
direct response to this problem.

#### **1.1. The Anatomy of Architectural Decay**

Senior engineers have witnessed this decay firsthand. It manifests in several
key ways, which FSD is designed to counteract:

1.  **Implicit Dependencies & The "Ripple Effect":** A change in one seemingly
    isolated part of the application causes unexpected failures in distant,
    unrelated parts. This occurs when modules have hidden, transitive
    dependencies that are not immediately obvious from the code's structure.
2.  **The "Bus Factor" and Knowledge Silos:** Critical knowledge about the
    system's architecture becomes concentrated in the minds of a few senior
    developers. When they are unavailable, development grinds to a halt. This is
    a symptom of an architecture that is not self-documenting or intuitive.
3.  **Refactoring Paralysis:** The fear of breaking the application prevents
    necessary refactoring. The codebase becomes brittle, and developers resort
    to workarounds and duplication rather than improving the core structure.
4.  **Onboarding Friction:** New developers take an inordinately long time to
    become productive. They struggle to build a mental model of the system
    because there is no consistent, predictable structure to guide them.
5.  **Inconsistent Reuse:** The project develops two opposing problems
    simultaneously:
    - **Uncontrolled Abstraction:** Developers, adhering to the DRY (Don't
      Repeat Yourself) principle, create premature or incorrect abstractions,
      placing them in a generic `utils` or `helpers` folder. These abstractions
      become highly coupled to specific contexts, making them difficult to
      change without breaking multiple features.
    - **Unnecessary Duplication:** Fearing the complexity of existing
      abstractions, developers copy and paste code, leading to multiple,
      slightly different implementations of the same logic scattered throughout
      the project.

#### **1.2. FSD's Core Proposition: A Standardized Mental Model**

FSD's fundamental proposition is that a standardized, explicit, and layered
architecture can mitigate these problems by providing a shared mental model for
the entire team. It posits that the cognitive load of understanding a complex
system can be dramatically reduced if the structure of the code itself reflects
the dependencies and scope of influence of its constituent parts.

This is achieved through a hierarchical system of decomposition based on three
primary axes:

1.  **Scope of Influence (Layers):** Grouping code by how "global" or "local"
    its impact is.
2.  **Business Domain (Slices):** Grouping code by the real-world concept or
    feature it represents.
3.  **Technical Purpose (Segments):** Grouping code by its role in the system
    (e.g., UI, business logic, API).

By enforcing strict rules about how these different groupings can interact, FSD
creates a system where the location of a file tells you a great deal about its
purpose, its dependencies, and the potential impact of changing it.

#### **1.3. A Needs-Driven, Business-Oriented Approach**

A crucial philosophical tenet of FSD is that the architecture should be driven
by the needs of the business and the user, not by purely technical
classifications. This is a departure from older patterns that might group code
by type (e.g., `components/`, `hooks/`, `reducers/`).

- **The "What" vs. The "Why":** FSD argues that grouping code by _what it is_ (a
  component, a hook) is less useful than grouping it by _why it exists_ (to
  implement the "user-profile" feature, to represent the "product" entity).
- **Ubiquitous Language:** This approach aligns closely with the concept of a
  "Ubiquitous Language" from Domain-Driven Design (DDD). The names of slices
  (`user`, `post`, `order`) should directly correspond to the terms used by
  business stakeholders. This bridges the gap between the product specification
  and the codebase, making the system more transparent to the entire team, not
  just engineers.
- **Feature-Centricity:** The name "Feature-Sliced" emphasizes that the primary
  unit of value delivery is the feature. By organizing code around features, the
  architecture directly maps to the work being done, making it easier to plan,
  implement, and reason about product-level changes.

**Nuance for Seniors:** This business-oriented structure has a profound effect
on team dynamics. It encourages developers to think about the product impact of
their code. When a task is "add a like button to a post," the developer knows to
look in `features/post-like` or `entities/post`. This is a much more direct
mapping than searching through a generic `components` directory. It forces a
conversation about what constitutes a "feature" or an "entity," which in turn
clarifies the product requirements themselves.

---

## **Part II: The Architectural Layers - A Vertical Hierarchy of Responsibility**

The most defining characteristic of FSD is its strict, layered structure. There
are seven layers, and the primary rule governing them is the **unidirectional
dependency flow**: a layer can only depend on layers _strictly below it_. This
creates a Directed Acyclic Graph (DAG) of dependencies at the highest level of
the architecture, which is fundamental to its stability.

<img src="https://feature-sliced.github.io/documentation/img/layers/folders-graphic-light.svg" alt="FSD Layers" width="200" />

Let's analyze each layer from the bottom up, as this reflects the dependency
flow.

### **Chapter 2: The `shared` Layer - The Foundational Bedrock**

The `shared` layer is the lowest and most fundamental layer. It contains code
that has zero knowledge of the application's specific business logic.

- **Purpose:** To provide application-agnostic, reusable tools, libraries, and
  configurations. Think of it as your project's internal "standard library" or
  "framework."
- **Constraints:** It cannot import from any other layer. It is the foundation
  upon which everything else is built.
- **Content (Segments):**
  - `shared/ui`: The UI kit. This is where you would implement your design
    system's components (`Button`, `Input`, `Modal`). These components should be
    "dumb" in the sense that they contain no business logic. They are styled and
    configured but are driven by props.
  - `shared/api`: Generic API client configuration. This includes setting up an
    `axios` or `fetch` instance, handling base URLs, interceptors for
    authentication tokens, and defining generic request functions (`GET`,
    `POST`). It does _not_ contain specific endpoint calls (e.g., `fetchUsers`).
  - `shared/lib`: Truly generic helper functions and libraries. This is the
    place for things like date formatters, string manipulation utilities, or
    wrappers around third-party libraries. **Crucially, this is not a "utils"
    dump.** Each file or sub-folder in `lib` should have a clear, singular
    purpose (e.g., `shared/lib/date-fns`, `shared/lib/string-utils`).
  - `shared/config`: Global, application-wide configuration, such as environment
    variables, route paths, and global feature flags.

**Nuance for Seniors:** The most common mistake is to pollute `shared` with
business-specific logic. The litmus test for a module's inclusion in `shared`
is: "Could I theoretically publish this module as an open-source library for any
application to use?" If the answer is no, it probably doesn't belong in
`shared`. The `shared` layer has the highest stability requirement; changes here
have the widest potential impact, so they must be made with extreme care.

### **Chapter 3: The `entities` Layer - The Business Nouns**

This layer represents the core business concepts of your application. These are
the "nouns" of your domain.

- **Purpose:** To encapsulate the data structure and core, reusable logic
  related to a specific business entity.
- **Examples:** `user`, `product`, `order`, `comment`.
- **Content (Slices):** Each folder within `entities` is a "slice" representing
  one entity. For example, `entities/user` would contain:
  - `model`: The entity's data store (e.g., a Redux slice, a Zustand store, or
    Effector stores for the user), selectors, and core business logic (e.g., a
    function to calculate a user's full name).
  - `ui`: Components that represent the entity in various contexts, but without
    any interactive "feature" logic. For example, `UserAvatar`, `UserCard`.
    These components are primarily for display and are composed by higher
    layers.
  - `api`: Functions for fetching or mutating this specific entity (e.g.,
    `fetchUserById`, `updateUser`).

**Nuance for Seniors:** The key distinction between `entities` and `features` is
that an entity represents _what something is_, while a feature represents _what
a user can do_. The `UserCard` in `entities/user/ui` might display a user's name
and avatar, but the "Add to Friends" button on that card would be a separate
`feature` that _uses_ the `UserCard`. This separation allows you to reuse the
visual representation of a user in many different contexts with different
interactive elements.

### **Chapter 4: The `features` Layer - The Business Verbs**

This layer contains the pieces of functionality that provide direct value to the
user—the "verbs" of your application.

- **Purpose:** To encapsulate the logic for a specific user interaction or
  business process.
- **Examples:** `add-to-cart`, `user-login`, `send-comment`, `post-like`.
- **Content (Slices):** Each folder is a slice representing one feature. For
  example, `features/post-like` would contain:
  - `ui`: The interactive UI for the feature, e.g., the `LikeButton` component
    itself.
  - `model`: The state and logic required for the feature to function, e.g., the
    logic to handle the click, call the API, and update the like count
    optimistically.
  - `api`: The specific API call for this feature, e.g., `likePostApi`.

**Nuance for Seniors:** A feature should be self-contained. It should
encapsulate all the necessary UI, state, and API calls to perform its action. It
can and should depend on `entities` (e.g., `features/post-like` needs to know
about the `post` entity), but it should not depend on other features or on the
specific page it's placed on. This makes features highly portable and reusable
across the application.

### **Chapter 5: The `widgets` Layer - The Compositional Blocks**

Widgets are the bridge between the abstract business logic of features/entities
and the concrete reality of pages.

- **Purpose:** To compose multiple `features` and `entities` into larger,
  self-contained UI blocks. They provide context and connect the lower-level
  modules.
- **Examples:** `PageHeader`, `PostList`, `Sidebar`, `CommentsSection`.
- **Content (Slices):** A widget like `widgets/PostList` would import the
  `PostCard` from `entities/post`, the `LikeButton` from `features/post-like`,
  the `ShareButton` from `features/post-share`, and arrange them into a cohesive
  list. It would also contain the logic for fetching the list of posts.

**Nuance for Seniors:** The `widgets` layer is crucial for preventing pages from
becoming overly complex. A page should be a simple composition of widgets. If a
page's render method is becoming very large, it's a sign that some of its
content should be extracted into a widget. Widgets are the primary mechanism for
UI composition and reuse at a macro level.

### **Chapter 6: The `pages` Layer - The Entry Points**

This layer represents the concrete pages of the application, typically
corresponding to routes.

- **Purpose:** To compose `widgets`, `features`, and `entities` to form a
  complete page.
- **Constraints:** A page is a slice, and therefore cannot import from another
  page. This is a critical rule that prevents the creation of a tangled web of
  page-to-page dependencies.
- **Content (Slices):** A page slice, e.g., `pages/home`, should ideally be very
  simple. Its primary job is layout. It fetches the data needed for the page and
  passes it down to the widgets it renders.

**Nuance for Seniors:** The "pages cannot import pages" rule forces a specific
pattern for handling shared logic between pages. If two pages need a similar
piece of functionality, that functionality must be extracted down into a
`widget`, `feature`, or `entity` slice, which both pages can then import. This
enforces a top-down data flow and prevents horizontal coupling.

### **Chapter 7: The `app` Layer - The Application Root**

The `app` layer is the final, top-most layer. It initializes the entire
application.

- **Purpose:** To set up routing, global stores, global styles, and any other
  application-wide initializations.
- **Content (Segments):** The `app` layer does not have slices. It contains
  segments like:
  - `providers`: Wraps the entire application with necessary context providers
    (Theme, Auth, Router, State Manager).
  - `styles`: Global CSS styles, resets, and themes.
  - `store`: The root store configuration (e.g., combining reducers in Redux).

**Nuance for Seniors:** The `app` layer is the _only_ place where all other
layers can be imported and composed. It is the "assembler" of the application.
The logic here should be purely compositional and initializational; it should
not contain any specific business logic.

---

## **Part III: Slices, Segments, and The Public API - Enforcing Modularity**

While layers provide the high-level structure, the real work of isolation and
organization happens within slices and their segments, governed by the Public
API rule.

### **Chapter 8: Slices vs. Segments - A Clarification**

This distinction is fundamental to FSD's organizational power.

- **Slices (Business Domain):** A slice is a folder that groups code related to
  a single business concept. `user`, `product`, `add-to-cart` are all slices.
  The key principle is **high cohesion**: everything related to "product" should
  be in the `product` slice.
- **Segments (Technical Purpose):** A segment is a folder _inside_ a slice (or
  inside `app`/`shared`) that groups code by its technical role. `ui`, `model`,
  `api` are segments.

**Example Structure:**

```
└── features/
    └── add-to-cart/    // Slice: The business domain
        ├── ui/         // Segment: Contains the <AddToCartButton> component
        ├── model/      // Segment: Contains the logic to update the cart store
        └── api/        // Segment: Contains the function to call the /cart/add endpoint
```

### **Chapter 9: The Public API - A Slice's Contract**

The Public API is the most important rule for maintaining modularity at the
slice level.

**The Rule:** A module outside of a slice is **only allowed to import from that
slice's public API file** (typically `index.ts`). It must **never** import
directly from a file deep inside the slice's internal structure.

**Correct Import:**

```typescript
import { AddToCartButton } from 'features/add-to-cart';
```

**Incorrect Import (Anti-Pattern):**

```typescript
import { AddToCartButton } from 'features/add-to-cart/ui/AddToCartButton'; // VIOLATION
```

**Why is this so important?**

1.  **Encapsulation and Information Hiding:** The slice internals are a black
    box. This gives the slice's maintainers the freedom to refactor its internal
    structure completely without breaking any other part of the application, as
    long as the public API contract is maintained.
2.  **Explicit Dependencies:** By looking at the `index.ts` file, you can
    immediately see the entire public interface of the slice. This makes
    dependencies explicit and easy to understand.
3.  **Reduced Coupling:** It prevents other parts of the application from
    becoming tightly coupled to the implementation details of a slice.

**The "Barrel File" Problem and Nuances:**

The `index.ts` pattern is often called a "barrel file." Senior engineers should
be aware of its potential downsides, which the FSD documentation acknowledges:

- **Bundler Performance:** On very large projects, numerous barrel files can
  sometimes slow down bundlers and language servers because they need to resolve
  a larger module graph.
- **Tree-Shaking:** Some older or poorly configured bundlers might struggle to
  tree-shake unused exports from a barrel file, potentially increasing bundle
  size.
- **Circular Dependencies:** It's easy to accidentally create a circular
  dependency by having a file inside a slice import from its own `index.ts`.

**FSD's Mitigation Strategies:**

- **For `shared/ui` and `shared/lib`:** The documentation recommends a more
  granular approach. Instead of one giant `index.ts` for all of `shared/ui`,
  have a separate `index.ts` for each component (`shared/ui/button/index.ts`,
  `shared/ui/input/index.ts`). This solves the tree-shaking and bundling problem
  for the most common case.
- **Linter Enforcement:** Use the official FSD linter,
  [Steiger](https://github.com/feature-sliced/steiger), to automatically detect
  and flag imports that violate the Public API rule.
- **Discipline:** The rule against internal files importing their own barrel
  file must be strictly followed.

### **Chapter 10: The `@x` Notation for Cross-Slice Imports**

The rule "slices on the same layer cannot import each other" is a powerful
constraint. However, in the `entities` layer, it can be overly restrictive.
Real-world business entities are often interconnected (e.g., a `Post` has an
`Author`, which is a `User`).

FSD provides a controlled "escape hatch" for this specific case: the `@x`
notation (read as "crossed with").

If `entities/artist` needs to reference the `Song` type from `entities/song`,
the `song` slice can define a special, explicit public API just for the `artist`
slice.

**Structure:**

```
└── entities/
    └── song/
        ├── @x/
        │   └── artist.ts  // Public API specifically for the 'artist' slice
        └── index.ts       // The regular public API
```

**Usage:**

```typescript
// inside entities/artist/model/artist.ts
import { Song } from 'entities/song/@x/artist'; // VALID IMPORT

interface Artist {
  songs: Song[];
}
```

**Architectural Significance:** This is not just a workaround. It's a way of
making the necessary coupling between business entities **explicit and visible**
in the file structure. It signals that `song` and `artist` are tightly coupled
domains and that changes to one may require changes to the other. It's a
documented, intentional violation of the default isolation rule, which is far
better than an implicit, ad-hoc one. This should be used sparingly and almost
exclusively on the `entities` layer.

---

## **Part IV: Practical Application and Technical Integration**

This section translates the architectural theory into practical guidance for
real-world projects, addressing common technical challenges.

### **Chapter 11: Integration with Frameworks (Next.js, SvelteKit)**

FSD is framework-agnostic, but popular meta-frameworks like Next.js have their
own opinionated folder structures that can conflict with FSD.

- **The `pages`/`app` Directory Conflict:** Next.js uses a root `pages` or `app`
  directory for its file-system-based routing. This directly conflicts with
  FSD's `pages` and `app` layers.
- **The Recommended Solution:** The FSD documentation recommends a clean
  separation. The Next.js routing directory (`pages` or `app`) should live at
  the project root, _outside_ the `src` folder where the FSD structure resides.
  The files inside the Next.js routing directory should be minimal "connector"
  files that simply import and export the actual page components from the FSD
  structure (`src/pages/...`).

**Example (Next.js Pages Router):**

```
.
├── pages/                # Next.js routing
│   └── users/
│       └── [id].tsx      # Connector file
└── src/                  # FSD structure
    └── pages/
        └── user-profile/ # FSD Page Slice
            ├── ui/
            │   └── UserProfilePage.tsx
            └── index.ts
```

**Connector File (`pages/users/[id].tsx`):**

```typescript
export {
  UserProfilePage as default,
  getServerSideProps,
} from 'src/pages/user-profile';
```

This pattern maintains the integrity of both the Next.js routing mechanism and
the FSD architecture. The same principle applies to SvelteKit's `src/routes`
directory, which can be reconfigured.

### **Chapter 12: State Management (React Query, Effector)**

FSD does not prescribe a state manager, but its structure guides where state
management logic should live.

- **Global State:** Logic for truly global state (e.g., authentication status,
  theme) can live in `entities/session` or `features/theme-switcher`.
- **Local/Feature State:** State that is specific to a feature (e.g., the input
  value of a search bar) should live within that feature's `model` segment
  (`features/search/model`).
- **Server Cache State (React Query/TanStack Query):**
  - **Query Keys:** The documentation suggests creating a "query factory" for
    each entity. This is an object that centralizes the logic for generating
    query keys. This factory should live in the entity's `api` segment (e.g.,
    `entities/post/api/post.queries.ts`). This keeps key management consistent
    and co-located with the entity.
  - **Mutations:** `useMutation` hooks can be defined in two ways:
    1.  As a custom hook in the `api` segment of the feature that uses it (e.g.,
        `features/update-post/api/useUpdateTitle.ts`). This is good for
        mutations tied to a specific action.
    2.  By defining the mutation _function_ in the entity's `api` segment
        (`entities/post/api/updatePost.ts`) and calling `useMutation` directly
        in the UI component. This is better for generic CRUD operations.

### **Chapter 13: Authentication Logic**

Authentication is a cross-cutting concern that touches multiple layers. FSD
provides a clear way to organize it.

1.  **UI (`pages/login`, `widgets/login-dialog`):** The login form itself is a
    page or a widget. It's responsible for gathering credentials.
2.  **API (`shared/api` or `entities/session/api`):** The function that sends
    credentials to the backend.
3.  **Token Storage & Session Management (`entities/session/model`):** This is
    the most critical part. The `session` entity is the canonical place to store
    the user's authentication state (token, user object, `isAuthenticated`
    flag). This logic is central to the business domain of "the current user."
4.  **Authenticated Requests (`shared/api`):** The generic API client in
    `shared/api` needs access to the auth token from `entities/session`. This is
    a classic FSD challenge: a lower layer (`shared`) needing data from a higher
    layer (`entities`). The recommended solutions involve a form of dependency
    injection:
    - The API client can be initialized or configured from the `app` layer,
      where it can be given a reference to the session store's `getState` method
      or a subscription.
    - The token can be stored in a secure, global context (like an HttpOnly
      cookie managed by the server part of a meta-framework, or a separate
      in-memory store) that the `shared/api` client can access without a direct
      import.

---

## **Part V: Governance and Adoption**

For senior engineers, implementing an architecture is only half the battle.
Ensuring its adoption, consistency, and evolution is equally important.

### **Chapter 14: Migration and Incremental Adoption**

FSD is not an all-or-nothing proposition. The documentation provides a
pragmatic, step-by-step migration path for existing codebases:

1.  **Establish the Boundaries:** Start by creating the top-level `app`,
    `pages`, and `shared` folders. Move existing code into these buckets. Move
    routing files into `app`, page components into `pages`, and everything else
    into `shared`. At this stage, you will have many rule violations.
2.  **Isolate Pages:** Enforce the "pages cannot import pages" rule. Find these
    cross-imports and either duplicate the code or, preferably, extract the
    shared functionality down into a new `widget` or `shared` module.
3.  **Decompose `shared`:** The initial `shared` folder will be a monolith.
    Systematically go through it and move page-specific logic back up into the
    relevant `pages` slice. What remains should be truly shared.
4.  **Introduce `entities` and `features`:** Identify reused business logic and
    UI. Extract user representations into `entities/user`, post-liking logic
    into `features/post-like`, and so on. This is the most intensive part of the
    refactoring.
5.  **Enforce Public APIs:** Once slices are defined, create `index.ts` files
    and refactor imports to go through them. Use the linter to enforce this.

This incremental approach allows a team to migrate a large application over time
without halting feature development.

### **Chapter 15: Tooling and Enforcement**

An architecture is only as good as its enforcement.

- **Linter ([Steiger](https://github.com/feature-sliced/steiger)):** This is a
  non-negotiable tool for any team adopting FSD. It automatically checks for
  import violations between layers and slices, enforcing the core architectural
  constraints. It turns architectural reviews from a manual, error-prone process
  into an automated check.
- **Generators (CLI/IDE Plugins):** Using generators to scaffold new slices and
  segments ensures that the folder structure is always correct and that public
  API files are created automatically. This reduces cognitive load and prevents
  inconsistencies.

### **Chapter 16: The FSD Mindset - A Conclusion for Architects**

Feature-Sliced Design is more than a set of rules; it's a disciplined way of
thinking about frontend architecture. It forces developers to constantly ask:

- **What is the scope of this module?** (Layer)
- **What business concept does this relate to?** (Slice)
- **What is its technical purpose?** (Segment)
- **What is its public contract with the rest of the application?** (Public API)

By providing a standardized, hierarchical framework for answering these
questions, FSD offers a powerful solution to the chaos of large-scale frontend
development. It trades some initial flexibility for long-term predictability,
maintainability, and scalability. For a senior engineer or architect, its true
value lies not just in organizing files, but in providing a common language and
a shared mental model that allows a team to build complex systems together,
effectively and sustainably.
