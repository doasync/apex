const g =
  typeof globalThis !== 'undefined'
    ? globalThis
    : ((typeof global !== 'undefined'
        ? global
        : typeof window !== 'undefined'
          ? window
          : self) as unknown as Record<string, any>);

function safeRequire(mod: string) {
  try {
    // @ts-ignore
    return typeof require === 'function' ? (global as any).require(mod) : null;
  } catch {
    return null;
  }
}

// Try to enable GC if not available
try {
  const v8 = safeRequire('v8');
  if (v8) {
    v8.setFlagsFromString('--expose_gc');
  }

  if (!g.gc) {
    const vm = safeRequire('vm');
    if (vm) {
      try {
        vm.runInNewContext('gc = global.gc'); // Sometimes needed to expose it
      } catch {
        /* noop */
      }
    }
  }
  if (!g.gc) {
    const vm = safeRequire('vm');
    if (vm) {
      g.gc = g.gc || vm.runInNewContext('gc');
    }
  }
} catch (e) {
  console.log('Failed to expose GC:', e);
}

const getGC = () => g.gc;
declare const WeakRef: any;

export async function detectLeak<T extends object>(
  setupFactory: () => Promise<T> | T,
  interaction: (instance: T) => Promise<void> | void,
  teardown: (instance: T) => Promise<void> | void,
): Promise<void> {
  const gc = getGC();
  if (typeof gc !== 'function') {
    console.log('Garbage collection is not exposed. Skipping leak test.');
    return; // Skip if GC is not available
  }

  let instance: T | null = await setupFactory();
  const ref = new WeakRef(instance);

  await interaction(instance);
  await teardown(instance);

  // Hard dereference
  instance = null;

  // Force GC multiple times to handle varying generational scavenges
  await new Promise((resolve) => setTimeout(resolve, 0));
  gc();
  await new Promise((resolve) => setTimeout(resolve, 50));
  gc();
  await new Promise((resolve) => setTimeout(resolve, 100));
  gc();

  if (ref.deref() !== undefined) {
    throw new Error(`Memory Leak Detected: Object was not garbage collected.`);
  }
}
