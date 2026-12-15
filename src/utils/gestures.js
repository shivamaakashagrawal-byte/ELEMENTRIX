export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const clamp = v => Math.max(0, Math.min(1, v));
const angle = (a, b, c) => {
  const u = [a.x - b.x, a.y - b.y, a.z - b.z], v = [c.x - b.x, c.y - b.y, c.z - b.z];
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return Math.acos(Math.max(-1, Math.min(1, d / (Math.hypot(...u) * Math.hypot(...v) || 1)))) * 180 / Math.PI;
};
export const defaultCal = { angle: 130, spread: 0.3 };
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];

export function measure(p) {
  const palm = dist(p[0], p[9]) || 1e-3;
  const angles = FINGERS.map(([m, j, t]) => angle(p[m], p[j], p[t]));
  const spread = (dist(p[8], p[12]) + dist(p[12], p[16]) + dist(p[16], p[20])) / 3 / palm;
  return { palm, angles, spread };
}

export function classify(p, cal) {
  const { palm, angles, spread } = measure(p);
  const ext = FINGERS.map(([, j, t], i) =>
    dist(p[t], p[0]) > dist(p[j], p[0]) ? clamp((angles[i] - cal.angle) / 30 + 0.5) : 0);
  const fold = ext.map(e => 1 - e);
  const thumb = clamp((dist(p[4], p[9]) / palm - 0.6) * 2);
  const scores = {
    fire: Math.min(ext[0], ext[1], ext[2], fold[3], 1 - thumb * 0.65),
    water: Math.min(...ext, thumb, clamp((spread - cal.spread) * 8 + 0.5)),
    bolt: Math.min(ext[0], ext[1], fold[2], fold[3], clamp((spread - 0.18) * 5 + 0.4)),
    earth: Math.min(...fold),
    // Bloom sign: thumb, index, middle and ring extended; little finger folded.
    // The thumb distinguishes it from Fire's three-finger sign.
    nature: Math.min(thumb, ext[0], ext[1], ext[2], fold[3]),
    ice: Math.min(ext[0], fold[1], fold[2], fold[3], 1 - thumb * 0.65),
  };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [gesture, confidence] = ranked[0];
  const runnerUp = ranked[1]?.[1] ?? 0;
  // Reject ambiguous hand poses instead of rapidly swapping between similar signs.
  return confidence >= 0.66 && confidence - runnerUp >= 0.12
    ? { gesture, confidence }
    : { gesture: null, confidence: Math.min(confidence, 0.59) };
}

// A new sign must be clear and stable; ambiguous frames do not replace the current element.
export function stabilize(state, gesture, now) {
  if (gesture !== state.candidate) { state.candidate = gesture; state.since = now; }
  const changingToAnotherElement = !!gesture && !!state.active && gesture !== state.active;
  const holdTime = !gesture ? 520 : changingToAnotherElement ? 380 : 260;
  if (now - state.since >= holdTime) state.active = gesture;
  return state.active;
}

export function isPinching(p, was) {
  const palm = dist(p[0], p[9]) || 1e-3;
  const notFist = dist(p[8], p[0]) > dist(p[5], p[0]) * 1.15;
  return notFist && dist(p[4], p[8]) / palm < (was ? 0.54 : 0.38);
}
