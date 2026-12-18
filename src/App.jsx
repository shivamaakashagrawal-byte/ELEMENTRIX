import { lazy, Suspense, useState } from 'react';
import Home from './components/Home.jsx';
const Experience = lazy(() => import('./components/Experience.jsx'));
export default function App() {
  const [mode, setMode] = useState('two');
  const [live, setLive] = useState(false);
  return live ? (
    <Suspense fallback={<div className="notice" role="status">Preparing the experience…</div>}>
      <Experience handMode={mode} onExit={() => setLive(false)} />
    </Suspense>
  ) : <Home onEnter={m => { setMode(m); setLive(true); }} />;
}
