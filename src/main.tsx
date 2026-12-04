import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import './styles/cinema.css';
import { App } from './app/App';
import { maybeRunNativeSmokeChecks } from './app/smokeRunner';

void maybeRunNativeSmokeChecks();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
