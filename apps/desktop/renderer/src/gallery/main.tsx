import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyLookParams } from '@innboard/ui';
import { Gallery } from './Gallery.js';
import '../styles.css';

applyLookParams(window.location.search, document.documentElement);

const root = document.getElementById('root');
if (!root) throw new Error('The #root element is missing.');
createRoot(root).render(
  <StrictMode>
    <Gallery open={new URLSearchParams(window.location.search).get('open')} />
  </StrictMode>,
);
