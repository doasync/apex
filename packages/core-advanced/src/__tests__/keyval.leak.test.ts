import { test, describe } from 'vitest';
import { keyval } from '../keyval';
import { model } from '../model';
import { define } from '../define';
import { detectLeak } from './utils/leak-detector';

describe('Memory Leak Attack: keyval', () => {
  const simpleModel = model({
    input: {
      value: define.store(0),
    },
  });

  test('Phase A: Naive Creation and Destruction', async () => {
    await detectLeak(
      () => keyval({ model: simpleModel }),
      () => {
        /* noop */
      },
      (kv) => kv.reset(),
    );
  });

  test('Phase B: Interaction (Add/Remove Items)', async () => {
    await detectLeak(
      () => keyval({ model: simpleModel }),
      async (kv) => {
        kv.add({ id: '1', input: { value: 1 } });
        kv.add({ id: '2', input: { value: 2 } });

        const sub1 = kv.$items.watch(() => {
          /* noop */
        });
        const sub2 = kv.$state.watch(() => {
          /* noop */
        });

        kv.update({ id: '1', input: { value: 10 } });

        kv.remove('1');
        kv.remove('2');

        sub1();
        sub2();
      },
      (kv) => kv.reset(),
    );
  });

  test('Phase C: Proxy Cache Leak (Closure)', async () => {
    const kv = keyval({ model: simpleModel });

    try {
      await detectLeak(
        () => kv.getItem('leaked-proxy'),
        () => {
          /* noop */
        },
        () => {
          /* noop */
        },
      );
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('Memory Leak Detected')) {
        console.log('Phase C: LEAK CONFIRMED (Proxy retained by keyval cache)');
        return;
      }
      throw e;
    }

    throw new Error('Phase C: FAILED TO DETECT LEAK (Proxy was collected?)');
  });
});
