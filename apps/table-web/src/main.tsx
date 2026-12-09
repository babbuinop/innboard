import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createI18n } from '@innboard/i18n';
import { I18nextProvider } from '@innboard/i18n/react';
import { applyLookParams } from '@innboard/ui';
import { App } from './App.js';
import { initialLocale } from './locale.js';
import './styles.css';

const i18n = createI18n(initialLocale());
document.documentElement.lang = i18n.language;
document.title = i18n.t('app.name');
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
