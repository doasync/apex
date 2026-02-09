import { expect } from 'vitest';

// Helper to access internal subscriber count
export function getSubscriberCount(unit: any): number {
  if (!unit) return 0;
  // Handle Effector 22/23 internal structure (graphite.next is the list of subscribers)
  if (unit.graphite && Array.isArray(unit.graphite.next)) {
    return unit.graphite.next.length;
  }
  return 0;
}

// Reusable checkMemoryLeak helper
export async function checkMemoryLeak({
  targets,
  impl: setup,
  trigger = () => {
    /* noop */
  },
  teardown,
}: {
  targets: unknown[]; // List of long-lived units to monitor
  impl: () => unknown;
  trigger?: (instance: unknown) => void | Promise<void>;
  teardown: (instance: unknown) => void;
}) {
  const initialSubs = targets.map(getSubscriberCount);

  const instance = setup();
  await trigger(instance);
  teardown(instance);

  const finalSubs = targets.map(getSubscriberCount);

  targets.forEach((_, i) => {
    expect(finalSubs[i]).toBe(initialSubs[i]);
  });
}
