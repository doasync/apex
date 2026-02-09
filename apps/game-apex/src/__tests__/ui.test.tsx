import { describe, it, expect } from 'vitest';
import { allSettled, fork } from 'effector';
import { game } from '../game/instance';

// Environment guard: check if running in browser mode
const isBrowser = typeof window !== 'undefined';

/**
 * UI tests for GameDemo component.
 * Verifies rendering of score and mode, and updates when score changes.
 * Skipped in Node.js environment, runs only in browser mode.
 */
(isBrowser ? describe : describe.skip)('GameDemo Component', () => {
  // Lazy-load browser-only modules inside the describe block
  // This prevents "vitest/browser can be imported only inside the Browser Mode" error
  let render: typeof import('vitest-browser-react').render;
  let page: typeof import('vitest/browser').page;
  let Provider: typeof import('effector-react').Provider;
  let GameDemo: typeof import('../app/GameDemo').GameDemo;

  // Load browser-only modules before running tests
  beforeAll(async () => {
    const [vitestBrowserReact, vitestBrowser, effectorReact, gameDemoModule] = await Promise.all([
      import('vitest-browser-react'),
      import('vitest/browser'),
      import('effector-react'),
      import('../app/GameDemo'),
    ]);

    render = vitestBrowserReact.render;
    page = vitestBrowser.page;
    Provider = effectorReact.Provider;
    GameDemo = gameDemoModule.GameDemo;
  });

  it('should render initial score and draw mode', async () => {
    const scope = fork({
      values: [[game.$score, 0]],
    });

    await render(
      <Provider value={scope}>
        <GameDemo />
      </Provider>,
    );

    // Verify score display
    await expect.element(page.getByText('Score: 0')).toBeInTheDocument();

    // Verify mode display (it's inside the color box)
    await expect.element(page.getByText('draw')).toBeInTheDocument();
  });

  it('should update UI when score changes to winning', async () => {
    const scope = fork({
      values: [[game.$score, 0]],
    });

    const { rerender } = await render(
      <Provider value={scope}>
        <GameDemo />
      </Provider>,
    );

    // Change score to winning
    await allSettled(game.updateScore, { scope, params: 10 });

    // Rerender with updated scope if needed (usually Provider handles it but let's be sure)
    await rerender(
      <Provider value={scope}>
        <GameDemo />
      </Provider>,
    );

    await expect.element(page.getByText('Score: 10')).toBeInTheDocument();
    await expect.element(page.getByText('winning')).toBeInTheDocument();
  });

  it('should update UI when score changes to losing', async () => {
    const scope = fork({
      values: [[game.$score, 0]],
    });

    const { rerender } = await render(
      <Provider value={scope}>
        <GameDemo />
      </Provider>,
    );

    // Change score to losing
    await allSettled(game.updateScore, { scope, params: -5 });

    await rerender(
      <Provider value={scope}>
        <GameDemo />
      </Provider>,
    );

    await expect.element(page.getByText('Score: -5')).toBeInTheDocument();
    await expect.element(page.getByText('losing')).toBeInTheDocument();
  });
});
