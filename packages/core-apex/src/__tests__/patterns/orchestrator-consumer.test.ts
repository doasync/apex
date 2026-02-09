import { describe, it, expect } from 'vitest';
import { model, define, create } from '../../../index';
import { sample } from 'effector';

describe('Orchestrator vs Consumer Patterns (7.5.1)', () => {
  it('Verify permission boundaries: Orchestrator controls lifecycle, Consumer uses data', async () => {
    // 1. Define DB (Low-level resource, encapsulated)
    const DBModel = model({
      api: {
        $data: define.store('initial'),
        update: define.action<string>(),
        readOnlyEvent: define.event<string>(),
      },
      impl: ({ api }) => {
        api.$data.on(api.update, (_, val) => val);
        sample({
          clock: api.update,
          target: api.readOnlyEvent,
        });
      },
    });

    // 2. Define Consumer (UserView) - Depends on data signals
    const UserViewModel = model({
      deps: {
        dbEvent: define.event<string>(),
      },
      api: {
        $received: define.store(''),
      },
      impl: ({ deps, api }) => {
        // Consumer logic
        api.$received.on(deps.dbEvent, (_, v) => v);
      },
    });

    // 3. Define Orchestrator (AdminModel) - Manages the assembly
    const AdminModel = model({
      api: {
        db: DBModel,
        view: UserViewModel,
      },
      impl: () => {
        // Orchestrator instantiates private parts
        const db = create(DBModel);

        // Orchestrator links them by passing specific ports (Consumer Pattern)
        const view = create(UserViewModel, {
          deps: {
            dbEvent: db.api.readOnlyEvent,
          },
        });

        // Orchestrator can also return them for testing or further control
        return { db, view };
      },
    });

    // Test Execution (Global State)
    const admin = create(AdminModel);

    // 1. Verify functionality: Consumer receives data
    admin.db.update('test-payload');
    expect(admin.view.$received.getState()).toBe('test-payload');

    // 2. Verify Permission Boundary: view doesn't have the db instance, only its port
    expect(typeof admin.view.dbEvent).toBe('function');
    expect(admin.view.dbEvent.__).toBeUndefined(); // No lifecycle accessor on the port itself

    // 3. Verify Orchestrator control over lifecycle
    expect(admin.db.__.$active.getState()).toBe(true);
    admin.db.__.disable();
    expect(admin.db.__.$active.getState()).toBe(false);

    // After disable, the db should be High-Z
    // Attempting to update should throw
    expect(() => admin.db.update('should-fail')).toThrow(/⛔ ZOMBIE LOGIC DETECTED/);

    expect(admin.view.$received.getState()).toBe('test-payload'); // Stays at payload-1
  });

  it('Hierarchical Permissions: Passing Ports, Not Power', async () => {
    // Verify that child cannot enable/disable its own dependency

    const TargetModel = model({
      api: {
        ping: define.action<void>(),
      },
    });

    const target = create(TargetModel);

    // If we pass only a unit:
    const unit = target.ping;
    expect(unit.enable).toBeUndefined();
    expect(unit.__).toBeUndefined();
  });
});
