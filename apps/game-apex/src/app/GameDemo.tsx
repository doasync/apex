import { useUnit } from 'effector-react';
import { combine } from 'effector';
import { $score, updateScore, game, stats } from '../game/instance';

const $currentColor = $score.map((score) => {
  if (score > 0) return 'green';
  if (score < 0) {
    const intensity = Math.min(Math.abs(score) * 5, 100);
    return `rgba(255, 0, 0, ${0.3 + intensity / 140})`;
  }
  return 'gray';
});

const $activeMode = $score.map((score) => {
  if (score > 0) return 'winning';
  if (score < 0) return 'losing';
  return 'draw';
});

export function GameDemo() {
  const [score, update] = useUnit([$score, updateScore]);
  const color = useUnit($currentColor);
  const totalLosingTime = useUnit(stats.$totalLosingTime);
  const activeVariant = useUnit($activeMode);

  return (
    <div
      data-testid="game-demo-container"
      className="bg-white p-6 rounded-xl shadow-md border border-gray-100 max-w-2xl w-full"
    >
      <h2 className="text-xl font-semibold mb-6 text-gray-800">
        Game Model Apex Demo
      </h2>
      <div className="mb-8 space-y-4">
        <label
          data-testid="score-label"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          Score: {score}
        </label>
        <input
          data-testid="score-slider"
          type="range"
          min="-100"
          max="100"
          value={score}
          onChange={(e) => update(Number(e.target.value))}
          className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
        />
      </div>

      <div
        data-testid="visual-box"
        data-mode={activeVariant}
        className="w-32 h-32 rounded-2xl flex items-center justify-center text-white font-bold text-lg shadow-inner transition-colors duration-300 mx-auto mb-8 text-center"
        style={{
          backgroundColor: color,
          textShadow: '0 0 4px rgba(0,0,0,0.5)',
        }}
      >
        {activeVariant}
      </div>

      <div className="bg-gray-50 p-4 rounded-lg border border-gray-200 mb-6">
        <strong className="text-gray-900">Total Time Lost:</strong>{' '}
        <span data-testid="total-losing-time" className="text-indigo-600 font-mono">
          {totalLosingTime}s
        </span>
      </div>

      <p className="text-sm text-gray-500 leading-relaxed">
        Move slider below 0 to trigger "losing" variant and red color intensity.
        Timer runs only when losing.
      </p>
    </div>
  );
}
