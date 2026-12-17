import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* Vercel Analytics: page views for the app at /app/. */}
    <Analytics />
  </StrictMode>,
);
