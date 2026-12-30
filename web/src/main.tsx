import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { watchWrites } from './api/remember';
import { App } from './App';
import { loadAllPages } from './app/lazyPage';
import { ToastProvider } from './components/Toast';
import { installContentZoom } from './lib/contentZoom';
import { trackPressedButtons } from './lib/pressedButton';
import { startPro } from './pro';
import './styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
watchWrites();
trackPressedButtons();
startPro();
installContentZoom();

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);

// After the first screen has its data, fetch the other screens' files.
window.addEventListener('load', () => setTimeout(() => void loadAllPages(), 2000));
