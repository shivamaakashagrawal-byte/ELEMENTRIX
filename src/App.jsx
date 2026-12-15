import { useState } from 'react';
import Home from './components/Home.jsx';
import Experience from './components/Experience.jsx';
export default function App() {
  const [mode, setMode] = useState('two');
  const [live, setLive] = useState(false);
  return live ? <Experience handMode={mode} onExit={() => setLive(false)} /> : <Home onEnter={m => { setMode(m); setLive(true); }} />;
}
