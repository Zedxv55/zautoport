import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// Real-user speed numbers (Vercel Speed Insights). Loaded after the page has finished, so it never slows the first paint.
window.addEventListener('load', () => {
  void import('@vercel/speed-insights').then(m => m.injectSpeedInsights());
}, { once: true });
