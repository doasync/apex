import { describe, it, expect } from 'vitest';
import { fork } from 'effector';
import { create } from '@effector/model-apex';
import { drawModel } from '../game/model/draw';
import { winningModel } from '../game/model/winning';

describe('Simple Models (Apex v2.0)', () => {
  describe('drawModel', () => {
    it('should have a read-only $color store with default "gray"', () => {
      const draw = create({ model: drawModel });
      const scope = fork();
      
      expect(scope.getState(draw.$color)).toBe('gray');
    });
  });

  describe('winningModel', () => {
    it('should have a read-only $color store with default "green"', () => {
      const winning = create({ model: winningModel });
      const scope = fork();
      
      expect(scope.getState(winning.$color)).toBe('green');
    });
  });
});
