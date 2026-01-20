import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import { invoke } from '@withease/factories';
import { AppView } from './view/AppView';
import { createApp } from './models/app';
import { AppProvider } from './view/AppContext';
import './index.css';

const container = document.querySelector('#root') as HTMLElement;

const root = ReactDOM.createRoot(container);

function Root() {
  const [apps, setApps] = useState(() => [
    { id: 'initial', instance: invoke(createApp) },
  ]);

  const addApp = () => {
    setApps((prev) => [
      ...prev,
      { id: crypto.randomUUID(), instance: invoke(createApp) },
    ]);
  };

  return (
    <div className="apps-container">
      {apps.map(({ id, instance }, index) => (
        <div
          key={id}
          data-testid={`instance-${index + 1}`}
          className="contents relative"
        >
          <span
            className="absolute inset-0 pointer-events-none"
            data-testid={`shell-instance-container-${index}`}
          />
          <AppProvider app={instance}>
            <AppView />
          </AppProvider>
        </div>
      ))}
      <button
        className="add-app-button relative"
        onClick={addApp}
        title="Add another phone"
        data-testid="add-instance-fab"
      >
        <span
          className="absolute inset-0"
          data-testid="shell-add-instance-button"
        />
        +
      </button>
    </div>
  );
}

root.render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
