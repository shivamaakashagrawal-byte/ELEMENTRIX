import { ELEMENTS } from '../utils/elements.js';
export default function HandStatus({ side, hand }) {
  const el = ELEMENTS[hand?.element];
  return (
    <section className={`hand ${side.toLowerCase()}`} style={{ '--c': el?.color || '#667' }}>
      <span>{side} hand</span>
      <h2>{el?.name || (hand ? 'Ready' : 'Not detected')}</h2>
      <p>{hand ? `Gesture: ${hand.pinch ? 'Pinch' : ELEMENTS[hand.raw]?.sign || 'none'}` : 'Show your hand to the camera'}</p>
      <meter min="0" max="1" value={hand?.raw ? hand.confidence : 0} />
      {hand?.pinch && <small className="charge-readout">CHARGE {Math.round((hand.charge || 0) * 100)}%</small>}
    </section>
  );
}
