import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { startDemo } from './demo';
import './ui/theme.css';

// Dead-code-eliminated outside the demo build.
if (import.meta.env.MODE === 'demo') void startDemo();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
