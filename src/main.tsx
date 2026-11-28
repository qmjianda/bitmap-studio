import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorProvider } from './store/editor';
import { ViewProvider } from './ui/view';
import { App } from './ui/App';
import './styles/app.css';

const container = document.getElementById('root');
if (!container) throw new Error('缺少 #root 挂载点');

createRoot(container).render(
  <React.StrictMode>
    <EditorProvider>
      <ViewProvider>
        <App />
      </ViewProvider>
    </EditorProvider>
  </React.StrictMode>,
);
