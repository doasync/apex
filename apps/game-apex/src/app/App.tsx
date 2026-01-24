import React from 'react';
import { GameDemo } from './GameDemo';

export function App() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-50">
      <div className="text-center w-full max-w-2xl px-4">
        <h1 className="text-4xl font-bold mb-8 text-gray-900">Game Apex</h1>
        <GameDemo />
      </div>
    </div>
  );
}
