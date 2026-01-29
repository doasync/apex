import { describe, it, expect } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { allSettled, fork } from 'effector';
import { Provider } from 'effector-react';
import { GameDemo } from '../app/GameDemo';
import { game } from '../game/instance';

/**
 * UI tests for GameDemo component.
 * Verifies rendering of score and mode, and updates when score changes.
 */
describe('GameDemo Component', () => {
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
