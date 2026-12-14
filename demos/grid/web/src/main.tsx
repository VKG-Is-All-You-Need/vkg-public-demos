import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'vkg-3d-layers/tokens.css';
import 'vkg-3d-layers/vkgLayers.css';
import './styles/app.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
