import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createI18n } from '@innboard/i18n';
import { I18nextProvider } from '@innboard/i18n/react';
import { applyLookParams, setTheme, storedTheme } from '@innboard/ui';
import { App } from './App.js';
import { initialLocale } from './locale.js';
import { viewFromPath } from './router.js';
import './styles.css';

const i18n = createI18n(initialLocale());
document.documentElement.lang = i18n.language;
document.title = i18n.t('app.name');
// The table's own tokens (tokens.css): the tablet's skin, shared by the phone, and by the TV until its own session.
document.documentElement.dataset.surface = 'table';
// The tablet and the phone follow their system or their own choice (DESIGN_SYSTEM §3.3); the TV is always dark.
const view = viewFromPath(window.location.pathname);
if (view === 'interactive' || view === 'player') setTheme(storedTheme(), false);
if (import.meta.env.DEV) applyLookParams(window.location.search, document.documentElement);

const root = document.getElementById('root');
if (!root) throw new Error('The #root element is missing.');
createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App />
    </I18nextProvider>
  </StrictMode>,
);
