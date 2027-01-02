import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { db } from './db';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root');

createRoot(root).render(
  <StrictMode>{db ? <App db={db} /> : <p role="alert">No database is connected to this build.</p>}</StrictMode>,
);
