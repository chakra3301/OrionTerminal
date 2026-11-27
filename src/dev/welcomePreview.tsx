import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WelcomeFlow } from '@/features/welcome/WelcomeFlow';
import '@/styles/tokens.css';
import '@/styles/themes.css';

if (!import.meta.env.DEV) throw new Error('Welcome review is development-only.');
function Review() {
  const [open, setOpen] = useState(true);
  return open ? <WelcomeFlow preview onClose={() => setOpen(false)} /> : <main style={{ padding: 48, fontFamily: 'var(--font-ui)', color: 'var(--t-primary)', background: 'var(--bg-0)', minHeight: '100vh' }}>
    <h1>Entrance complete.</h1><p>The welcome has returned control to its app host.</p><button onClick={() => setOpen(true)}>Review again</button>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Review />);
