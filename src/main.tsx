import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './lib/device';

// The stock page needs no sign-in, so it loads none of the POS.
const StockPage = lazy(() => import('./portals/StockPage'));
const stock = window.location.pathname.replace(/\/$/, '') === '/stock';
if (stock) document.title = 'Stock · Leather House';

// Keep the app on the device so it opens without internet (a power cut also takes the router down).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg.active?.postMessage('refresh'))
      .catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {stock ? (
      <Suspense fallback={null}>
        <StockPage />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
