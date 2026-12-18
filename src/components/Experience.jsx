import { useEffect, useRef, useState } from 'react';
import { useEngine } from '../hooks/useEngine.js';
import HandStatus from './HandStatus.jsx';

const FUSION_NAMES = {
  'fire+water': 'STEAM BURST', 'bolt+fire': 'PLASMA SURGE', 'earth+fire': 'MAGMA CORE',
  'bolt+water': 'STORM CURRENT', 'earth+water': 'MUD FLOW', 'bolt+earth': 'SEISMIC CHARGE',
  'fire+fire': 'INFERNO', 'water+water': 'MAELSTROM', 'earth+earth': 'TECTONIC', 'bolt+bolt': 'SUPERCELL',
  'nature+nature': 'VERDANT AWAKENING', 'fire+nature': 'WILDFIRE BLOOM',
  'nature+water': 'LIFE CURRENT', 'earth+nature': 'WORLDROOT', 'bolt+nature': 'THUNDERBLOOM',
  'ice+ice': 'ABSOLUTE ZERO', 'fire+ice': 'FROSTFIRE', 'ice+water': 'GLACIAL TIDE',
  'bolt+ice': 'HAILSTORM', 'earth+ice': 'PERMAFROST', 'ice+nature': 'FROSTBLOOM',
};
const fusionName = hands => {
  const a = hands?.[0]?.element, b = hands?.[1]?.element;
  if (!a || !b) return 'ELEMENTAL FUSION';
  return FUSION_NAMES[[a, b].sort().join('+')] || 'ELEMENTAL FUSION';
};

export default function Experience({ onExit, handMode = 'two' }) {
  const root = useRef(), videoRef = useRef(), fxRef = useRef(), overlayRef = useRef();
  const [opts, setOpts] = useState({ muted: false, low: false, skeleton: true, ability: 'charge', graphics: 'ultra', handMode });
  const [deviceId, setDeviceId] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const settings = useRef(opts); settings.current = { ...opts, handMode };
  const { status, error, hud, devices, recalibrate, resetCal } = useEngine({ videoRef, fxRef, overlayRef, settings, deviceId, retryToken });
  const flip = k => setOpts(o => ({ ...o, [k]: !o[k] }));
  const setAbility = ability => setOpts(o => ({ ...o, ability }));
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : root.current.requestFullscreen?.())?.catch(() => {});
  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen(); }, []);

  return (
    <div className="stage" ref={root}>
      <video ref={videoRef} playsInline muted />
      <div ref={fxRef} className="layer" />
      <canvas ref={overlayRef} className="layer" />
      <header><h1>ELEMENT<b>X</b></h1><span className="fps-readout">{hud.fps} FPS</span><span className="mode-label">{handMode === 'four' ? '4-HAND PRO' : '2-HAND LITE'}</span><span className="mode-label">{(opts.ability || 'charge').toUpperCase()} MODE</span><button onClick={onExit}>Exit experience</button></header>
      {(status || error) && (
        <div className="notice" role="alert"><p>{error || status}</p>{error && <div className="notice-actions"><button onClick={() => setRetryToken(value => value + 1)}>Retry camera</button><button onClick={onExit}>Back to home</button></div>}</div>
      )}
      {hud.calibrating && <div className="banner">Hold one open palm, fingers spread, toward the camera…</div>}
      {hud.merged && <div className="banner fusion-banner"><small>DUAL ELEMENT COMBINATION</small><strong>{fusionName(hud.hands)}</strong></div>}
      <HandStatus side="Left" hand={hud.hands[0]} />
      <HandStatus side="Right" hand={hud.hands[1]} />
      <HandStatus side="Extra-left" hand={hud.hands[2]} />
      <HandStatus side="Extra-right" hand={hud.hands[3]} />
      <div className="throw-hint">PINCH TO CATCH & CHARGE <span>•</span> MOVE + RELEASE TO THROW</div>
      {opts.ability === 'arena' && <div className="arena-score"><strong>ARENA SCORE</strong><b>{hud.arenaScore || 0}</b><small>COMBO × {hud.arenaCombo || 0}</small></div>}
      <nav>
        <div className="ability-controls">{[['charge','Charge'],['shield','Shield'],['portal','Portal'],['arena','Arena']].map(([key,label]) => <button key={key} className="ability-button" aria-pressed={opts.ability === key} onClick={() => setAbility(key)}>{label}</button>)}</div>
        {devices.length > 0 && (
          <select value={deviceId} onChange={e => setDeviceId(e.target.value)} aria-label="Camera">
            <option value="">Laptop / default camera</option>
            {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
          </select>
        )}
        <button onClick={recalibrate}>Recalibrate</button>
        <button onClick={resetCal}>Reset calibration</button>
        <button aria-pressed={opts.skeleton} onClick={() => flip('skeleton')}>Hand markers</button>
        <label className="graphics-control">Graphics
          <select value={opts.graphics} onChange={e => setOpts(o => ({ ...o, graphics: e.target.value }))} aria-label="Graphics quality">
            <option value="ultra">Ultra · 4K target</option>
            <option value="high">High</option>
            <option value="balanced">Balanced</option>
            <option value="performance">Performance</option>
          </select>
        </label>
        <button aria-pressed={soundEnabled} disabled={!!status || !!error} onClick={() => setSoundEnabled(true)}>{soundEnabled ? 'Sound enabled' : 'Enable sound'}</button>
        <button aria-pressed={opts.muted} onClick={() => flip('muted')}>Mute</button>
        <button onClick={fullscreen}>Fullscreen</button>
      </nav>
    </div>
  );
}
