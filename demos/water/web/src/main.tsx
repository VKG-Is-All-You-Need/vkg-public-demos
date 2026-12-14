import React from 'react';
import ReactDOM from 'react-dom/client';
import 'vkg-3d-layers/tokens.css';
import 'vkg-3d-layers/vkgLayers.css';
import './styles/app.css';
import { App } from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
