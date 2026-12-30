import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { TrayPopup } from './components/TrayPopup';
import './index.css';

const isTrayMode = new URLSearchParams(window.location.search).get('mode') === 'tray';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{isTrayMode ? <TrayPopup /> : <App />}</React.StrictMode>,
);
