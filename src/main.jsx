import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import { initApi } from './api';
import './index.css';

// Restore the saved theme before first paint so there's no light flash
if (localStorage.getItem('medpos-theme') === 'dark') {
  document.documentElement.classList.add('dark');
}

// Resolve the embedded API server's dynamic port (via Electron IPC) before rendering
initApi().then(() => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <HashRouter>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </HashRouter>
    </React.StrictMode>
  );
});
