/**
 * FreshFood Rocks IDE Application Entry Point.
 * Mounts the React 19 root inside `<AppErrorBoundary>` with an explicit DOM container guard.
 *
 * Official Documentation:
 * - React createRoot: https://react.dev/reference/react-dom/client/createRoot
 * - React Error Boundaries: https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary
 */

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import './index.css';

const rootContainer = document.getElementById('root');
if (!rootContainer) {
  throw new Error('FreshFood Rocks IDE failed to mount: #root element was not found in index.html.');
}

createRoot(rootContainer).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
