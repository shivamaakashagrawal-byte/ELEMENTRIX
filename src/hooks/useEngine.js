import { useEffect, useRef, useState } from 'react';
import { classify, stabilize, isPinching, measure, defaultCal } from '../utils/gestures.js';
import { ELEMENTS } from '../utils/elements.js';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const BONES = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[0,17]];
const fail = e => ({
  NotAllowedError: 'Camera permission was blocked. Click the camera icon in the address bar, allow access, and reload the experience.',
  NotFoundError: 'No camera was found. Check that your laptop webcam is enabled in Windows settings.',
  NotReadableError: 'The camera is busy. Close other apps using it, then try again.',
}[e.name] || `Could not start: ${e.message}`);

export function useEngine({ videoRef, fxRef, overlayRef, settings, deviceId, retryToken = 0 }) {
  const [status, setStatus] = useState('Starting camera…');
  const [error, setError] = useState('');
  const [hud, setHud] = useState({ hands: [null, null, null, null], fps: 0, merged: false, arenaScore: 0, arenaCombo: 0 });
  const [devices, setDevices] = useState([]);
  const cal = useRef({ ...defaultCal });
  const calibration = useRef(null);

  useEffect(() => {
    let dead = false, raf = 0, stream, landmarker, scene, sound;
    const video = videoRef.current, overlay = overlayRef.current, g = overlay.getContext('2d');
    const tracks = [0, 1, 2, 3].map(() => ({ stable: { active: null }, hand: null, seen: 0, pinch: false, wasPinching: false, pinchPath: [], gestureSince: 0, charge: 0, lastDetect: 0 }));
    const projectiles = [];
    let fusionBurst = null, lastThrowAt = 0, arenaScore = 0, arenaCombo = 0, lastArenaHit = 0;
    const unlockAudio = () => { sound?.unlock?.().catch(() => {}); };
    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);
    setError(''); setStatus('Starting camera…');

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires a secure page. Use Chrome or Edge on localhost or an HTTPS website.');
      // 640×360 is a deliberate balance: enough detail for finger landmarks,
      // without asking the main thread to process an unnecessary 720p camera feed.
      const videoConstraints = deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } }
        : { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } };
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraints });
      if (dead) return stop();
      video.srcObject = stream;
      await video.play();
      const all = await navigator.mediaDevices.enumerateDevices();
      if (dead) return;
      setDevices(all.filter(d => d.kind === 'videoinput'));
      setStatus('Loading hand tracking…');
      const [vision, sceneModule, soundModule] = await Promise.all([
        import('@mediapipe/tasks-vision'),
        import('../effects/scene.js'),
        import('../effects/sound.js'),
      ]);
      const files = await vision.FilesetResolver.forVisionTasks(WASM);
      const make = delegate => vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: settings.current.handMode === 'four' ? 4 : 2,
      });
      const made = await make('GPU').catch(() => make('CPU'));
      if (dead) return made.close();
      landmarker = made;
      scene = sceneModule.createScene(fxRef.current, settings.current.handMode === 'four' ? 4 : 2);
      sound = soundModule.createSound();
      setStatus('');
      loop(performance.now());
    }

    let last = performance.now(), videoTime = -1, lastDetectAt = 0, lastRenderAt = 0, hudAt = 0, frames = 0, size = '', mergedState = false;
    const renderInterval = 1000 / 60;
    const detectInterval = settings.current.handMode === 'four' ? 1000 / 15 : 1000 / 20;

    function detect(now, W, H) {
      const res = landmarker.detectForVideo(video, now);
      const vw = video.videoWidth, vh = video.videoHeight, s = Math.max(W / vw, H / vh);
      const map = p => ({ x: (1 - p.x) * vw * s + (W - vw * s) / 2, y: p.y * vh * s + (H - vh * s) / 2 });
      const found = res.landmarks.map((lm, i) => {
        const pts = lm.map(map);
        const c = [0, 5, 9, 13, 17].reduce((a, j) => ({ x: a.x + pts[j].x / 5, y: a.y + pts[j].y / 5 }), { x: 0, y: 0 });
        // MediaPipe labels assume a mirrored input; we pass the raw frame, so swap.
        const side = res.handedness[i][0].categoryName === 'Left' ? 1 : 0;
        return { pts, c, world: res.worldLandmarks[i], side };
      });
      // Assign up to four detected hands to stable slots using proximity.
      // The first two slots retain left/right preference; slots 3–4 allow a second person.
      const assigned = Array(4).fill(null);
      const unused = new Set([0, 1, 2, 3]);
      found.forEach(f => {
        let best = -1, bestCost = Infinity;
        for (const i of unused) {
          const h = tracks[i].hand;
          const proximity = h ? Math.hypot(f.c.x - h.x, f.c.y - h.y) / W : 0.28;
          const sidePenalty = i < 2 ? (f.side === i ? 0 : 0.18) : 0.08 + (i === 2 ? 0 : 0.02);
          const score = proximity + sidePenalty;
          if (score < bestCost) { bestCost = score; best = i; }
        }
        if (best >= 0) { assigned[best] = f; unused.delete(best); }
      });
      tracks.slice(0, settings.current.handMode === 'four' ? 4 : 2).forEach((tr, i) => {
        const f = assigned[i];
        if (!f) return;
        tr.seen = now; tr.found = f;
        tr.wasPinching = tr.pinch;
        const heldElement = tr.stable.active;
        tr.pinch = isPinching(f.world, tr.pinch);
        const detectDt = tr.lastDetect ? Math.min(0.08, (now - tr.lastDetect) / 1000) : 0.033;
        tr.lastDetect = now;
        if (tr.pinch) tr.charge = Math.min(1, tr.charge + detectDt / 1.45);
        else if (!tr.wasPinching) tr.charge = Math.max(0, tr.charge - detectDt * 2.8);
        const { gesture, confidence } = classify(f.world, cal.current);
        tr.confidence = confidence; tr.raw = gesture;

        // Keep a short, timestamped path only while the user is holding the catch pinch.
        // The throw vector is derived from this path, not from render-frame jitter.
        if (tr.pinch && !tr.wasPinching) tr.pinchPath = [];
        if (tr.pinch) {
          tr.pinchPath.push({ x: f.c.x, y: f.c.y, t: now });
          tr.pinchPath = tr.pinchPath.filter(q => now - q.t <= 260).slice(-8);
        }
        if (tr.wasPinching && !tr.pinch && heldElement && tr.pinchPath.length >= 2 && now - lastThrowAt > 180) {
          const path = tr.pinchPath;
          const first = path[0], lastPoint = path[path.length - 1];
          const dx = lastPoint.x - first.x, dy = lastPoint.y - first.y;
          const elapsed = Math.max(45, lastPoint.t - first.t) / 1000;
          const distance = Math.hypot(dx, dy);
          const speed = distance / elapsed;
          // Ignore tiny tremors; preserve the actual screen-space swipe direction (up, down, left or right).
          if (distance > 34 && speed > 235) {
            const inv = 1 / (distance || 1);
            const launchSpeed = Math.max(620, Math.min(1250, speed * 1.42)) * (1 + tr.charge * 0.55);
            projectiles.push({ x: lastPoint.x, y: lastPoint.y, vx: dx * inv * launchSpeed, vy: dy * inv * launchSpeed,
              r: Math.max(22, (tr.hand?.r || 70) * (0.34 + tr.charge * 0.08)), element: heldElement, life: 2.6, charge: tr.charge });
            tr.charge = 0;
            while (projectiles.length > 2) projectiles.shift();
            lastThrowAt = now;
            if (!settings.current.muted) sound.throw?.(heldElement);
          }
          tr.pinchPath = [];
        }
        // Element selection is deliberately frozen during a catch/throw, preventing finger-shape noise from switching it.
        if (!tr.pinch && !tr.wasPinching) stabilize(tr.stable, gesture, now);
        else tr.stable.candidate = tr.stable.active;
      });
      const c = calibration.current;
      if (c) {
        if (found[0]) c.samples.push(measure(found[0].world));
        if (now > c.until) {
          if (c.samples.length > 10) {
            const avg = fn => c.samples.reduce((a, m) => a + fn(m), 0) / c.samples.length;
            cal.current = {
              angle: Math.max(105, Math.min(145, avg(m => m.angles.reduce((a, b) => a + b) / 4) - 40)),
              spread: Math.max(0.2, Math.min(0.45, avg(m => m.spread) * 0.7)),
            };
          }
          calibration.current = null;
        }
      }
    }

    let fusionVisualKey = '', fusionVisualStarted = 0;

    function draw(W, H) {
      g.clearRect(0, 0, W, H);
      g.lineWidth = 1.5;
      if (settings.current.skeleton) tracks.slice(0, settings.current.handMode === 'four' ? 4 : 2).forEach(tr => {
        if (!tr.hand) return;
        const p = tr.found.pts, color = ELEMENTS[tr.stable.active]?.color || '#cfd6ff';
        g.strokeStyle = color + '88'; g.fillStyle = color;
        BONES.forEach(b => { g.beginPath(); b.forEach((j, i) => g[i ? 'lineTo' : 'moveTo'](p[j].x, p[j].y)); g.stroke(); });
        p.forEach(q => g.fillRect(q.x - 2, q.y - 2, 4, 4));
        if (tr.pinch) {
          g.strokeStyle = '#fff'; g.beginPath(); g.arc(tr.hand.x, tr.hand.y, 22, 0, 7); g.stroke();
          g.fillText('Grabbing', tr.hand.x + 28, tr.hand.y);
        }
      });
      // 2D overlay pass for the branching lightning arcs; fire and water are rendered in 3D.
      const nowFx = performance.now() * 0.001;
      tracks.forEach((tr, slotIndex) => {
        const h = tr.hand, el = h?.element;
        if (!h || !el) return;
        const { x, y, r } = h;
        g.save(); g.globalCompositeOperation = 'lighter';
 if (el === 'bolt') {
          const flicker = Math.sin(nowFx * 31 + slotIndex * 4) > -0.25;
          if (flicker) {
            const drawArc = (angle, reach, width, alpha) => {
              const ex = x + Math.cos(angle) * reach, ey = y + Math.sin(angle) * reach;
              const points = [{ x, y }];
              const steps = 8;
              for (let j = 1; j < steps; j++) {
                const k = j / steps;
                points.push({ x: x + (ex - x) * k + (Math.random() - 0.5) * r * 0.34,
                  y: y + (ey - y) * k + (Math.random() - 0.5) * r * 0.34 });
              }
              points.push({ x: ex, y: ey });
              g.globalAlpha = alpha; g.lineCap = 'round'; g.lineJoin = 'round';
              const stroke = (color, w, blur) => {
                g.strokeStyle = color; g.lineWidth = w; g.shadowColor = '#8c9dff'; g.shadowBlur = blur;
                g.beginPath(); points.forEach((p, j) => g[j ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke();
              };
              stroke('#5147ff', width * 3.4, 22); stroke('#8e9cff', width * 1.55, 13); stroke('#c8d9ff', width * 0.48, 5);
              // Small forked branches off the main bolt.
              [2, 4, 6].forEach((idx, bi) => {
                if (Math.random() < 0.78) {
                  const base = points[idx], dir = angle + (bi % 2 ? 1 : -1) * (0.65 + Math.random() * 0.55);
                  const endX = base.x + Math.cos(dir) * r * (0.38 + Math.random() * 0.35);
                  const endY = base.y + Math.sin(dir) * r * (0.38 + Math.random() * 0.35);
                  g.beginPath(); g.moveTo(base.x, base.y);
                  g.lineTo(base.x + (endX - base.x) * 0.52 + (Math.random() - .5) * 8, base.y + (endY - base.y) * .52);
                  g.lineTo(endX, endY); g.strokeStyle = '#dce7ff'; g.lineWidth = width * .7; g.shadowBlur = 12; g.stroke();
                }
              });
            };
            for (let j = 0; j < 4; j++) drawArc(nowFx * 1.3 + j * Math.PI / 2 + slotIndex, r * (1.25 + (j % 2) * 0.55), 2.1, 0.92);
            const corona = g.createRadialGradient(x, y, 2, x, y, r * 0.95);
            corona.addColorStop(0, 'rgba(235,244,255,0.3)'); corona.addColorStop(0.3, 'rgba(100,115,255,0.17)'); corona.addColorStop(1, 'rgba(70,70,255,0)');
            g.fillStyle = corona; g.beginPath(); g.arc(x, y, r * 0.95, 0, Math.PI * 2); g.fill();
          }
        }
        g.restore();
      });
      // Catch-and-throw feedback: pinch catches the current element in the palm.
      tracks.forEach(tr => {
        const h = tr.hand; if (!h?.element || !h.pinch) return;
        const color = ELEMENTS[h.element]?.color || '#8b9cff';
        g.save(); g.globalCompositeOperation = 'lighter';
        const pulse = 0.9 + Math.sin(nowFx * 8) * 0.08;
        const grad = g.createRadialGradient(h.x, h.y, 2, h.x, h.y, h.r * 0.72);
        grad.addColorStop(0, color + 'aa'); grad.addColorStop(0.55, color + '44'); grad.addColorStop(1, color + '00');
        g.fillStyle = grad; g.beginPath(); g.arc(h.x, h.y, h.r * pulse * 0.72, 0, Math.PI * 2); g.fill();
        g.strokeStyle = color; g.lineWidth = 2; g.shadowColor = color; g.shadowBlur = 14;
        g.beginPath(); g.arc(h.x, h.y, h.r * (0.58 + 0.04 * Math.sin(nowFx * 6)), nowFx, nowFx + Math.PI * 1.55); g.stroke();
        g.restore();
      });
      // Soft, colour-led collision bloom; intentionally avoids the harsh white flash.
      if (fusionBurst && performance.now() < fusionBurst.until) {
        const age = 1 - (fusionBurst.until - performance.now()) / 850;
        const radius = fusionBurst.r * (0.25 + age * 2.1);
        const colors = [ELEMENTS[fusionBurst.a]?.color || '#9b7bff', ELEMENTS[fusionBurst.b]?.color || '#67df83'];
        g.save(); g.globalCompositeOperation = 'source-over';
        colors.forEach((color, i) => { g.globalAlpha = (1 - age) * 0.34; g.strokeStyle = color; g.lineWidth = 3 - age * 1.8; g.shadowColor = color; g.shadowBlur = 18; g.beginPath(); g.arc(fusionBurst.x, fusionBurst.y, radius * (i ? 0.78 : 1), nowFx + i, nowFx + i + Math.PI * 1.7); g.stroke(); });
        g.globalAlpha = (1 - age) * 0.16; const bloom = g.createRadialGradient(fusionBurst.x, fusionBurst.y, 1, fusionBurst.x, fusionBurst.y, radius);
        bloom.addColorStop(0, colors[0] + '99'); bloom.addColorStop(0.45, colors[1] + '44'); bloom.addColorStop(1, colors[1] + '00');
        g.fillStyle = bloom; g.beginPath(); g.arc(fusionBurst.x, fusionBurst.y, radius, 0, Math.PI * 2); g.fill(); g.restore();
      } else if (fusionBurst) fusionBurst = null;

      // Cinematic fusion pass: each pair gets a recognizable signature and a one-shot impact burst.
      const ha = tracks[0].hand, hb = tracks[1].hand;
      if (ha?.element && hb?.element) {
        const gap = Math.hypot(ha.x - hb.x, ha.y - hb.y) / (ha.r + hb.r);
        if (gap < 2.2) {
          const x = (ha.x + hb.x) / 2, y = (ha.y + hb.y) / 2;
          const r = Math.max(42, Math.min(150, (ha.r + hb.r) * 0.72));
          const key = [ha.element, hb.element].sort().join('+');
          const palettes = {
            'fire+fire':['#ff3100','#ffd34e'], 'water+water':['#087bff','#baf7ff'],
            'earth+earth':['#76502e','#e5b77b'], 'bolt+bolt':['#6048ff','#9db7f5'],
            'fire+water':['#ff9b45','#b9f5ff'], 'bolt+fire':['#a68bff','#ff6b35'],
            'earth+fire':['#ff6b24','#ffc34d'], 'bolt+water':['#70caff','#c8eaff'],
            'earth+water':['#54c8b1','#9a7049'], 'bolt+earth':['#b5a0ff','#d7a66d'],
            'nature+nature':['#2b9b4d','#c8ff8a'], 'fire+nature':['#ff6b25','#8ff078'],
            'nature+water':['#20a9a0','#b5f7c8'], 'earth+nature':['#76502e','#79df70'], 'bolt+nature':['#8f8aff','#9affc0'],
            'ice+ice':['#48bde8','#91dff5'], 'fire+ice':['#ff8b62','#79c9e9'], 'ice+water':['#3ca9ed','#82d7ef'],
            'bolt+ice':['#7189e8','#8bcbe8'], 'earth+ice':['#648eaa','#8bc9e3'], 'ice+nature':['#4cbfae','#8adcc9']
          };
          const [c1,c2] = palettes[key] || ['#8d75e8','#6caedb'];
          const now = performance.now() * 0.001;
          if (key !== fusionVisualKey) { fusionVisualKey = key; fusionVisualStarted = performance.now(); }
          const age = (performance.now() - fusionVisualStarted) / 1000;
          const charge = Math.min(1, age / 0.48);
          const impact = Math.max(0, 1 - Math.max(0, age - 0.48) / 0.85);
          g.save(); g.globalCompositeOperation = 'source-over';
          // Converging energy streams make the hands feel connected before the fusion blooms.
          const stream = (sx, sy, color, direction) => {
            g.beginPath(); g.moveTo(sx, sy);
            for (let i = 1; i <= 8; i++) {
              const k = i / 8, bend = Math.sin(now * 8 + i * 1.7) * r * 0.08;
              g.lineTo(sx + (x - sx) * k + bend * direction, sy + (y - sy) * k - bend);
            }
            g.strokeStyle = color; g.lineWidth = 2 + charge * 3; g.shadowColor = color; g.shadowBlur = 20; g.stroke();
          };
          g.globalAlpha = 0.34; stream(ha.x, ha.y, c1, 1); stream(hb.x, hb.y, c2, -1);
          const pulse = 0.88 + 0.12 * Math.sin(now * 8);
          const glow = g.createRadialGradient(x,y,2,x,y,r*(1.1 + charge * 0.55));
          glow.addColorStop(0,c1+'bb'); glow.addColorStop(0.28,c2+'66'); glow.addColorStop(1,c2+'00');
          g.fillStyle = glow; g.beginPath(); g.arc(x,y,r*(1.1 + charge * 0.55),0,Math.PI*2); g.fill();
          // Expanding impact shockwave, strongest at the instant of combination.
          if (impact > 0) {
            g.globalAlpha = impact * 0.48; g.lineWidth = 1.5 + impact * 3.2; g.strokeStyle = c1; g.shadowColor = c2; g.shadowBlur = 16;
            g.beginPath(); g.arc(x,y,r*(0.35 + (1-impact)*2.2),0,Math.PI*2); g.stroke();
          }
          const coreGlow = g.createRadialGradient(x,y,1,x,y,r*0.2*pulse);
          coreGlow.addColorStop(0,c1+'cc'); coreGlow.addColorStop(0.48,c2+'88'); coreGlow.addColorStop(1,c2+'00');
          g.globalAlpha = 0.82; g.fillStyle = coreGlow; g.beginPath(); g.arc(x,y,r*0.2*pulse,0,Math.PI*2); g.fill();
          const orbit = (count, color, radius, speed, shape='dot') => {
            for (let i=0;i<count;i++) {
              const a = now*speed + i*Math.PI*2/count;
              const rr = radius * (0.78 + 0.22*Math.sin(now*2.4+i*1.8));
              const px=x+Math.cos(a)*rr, py=y+Math.sin(a)*rr*0.72;
              g.fillStyle=color; g.shadowColor=color; g.shadowBlur=7; g.beginPath();
              if (shape === 'leaf') { g.save(); g.translate(px,py); g.rotate(a); g.ellipse(0,0,4,9,0,0,Math.PI*2); g.restore(); }
              else if (shape === 'rock') { g.save(); g.translate(px,py); g.rotate(a); g.fillRect(-5,-5,10,10); g.restore(); }
              else { g.save(); g.translate(px,py); g.rotate(a + Math.PI / 2); g.ellipse(0,0,shape==='ember'?2.6:1.8,shape==='ember'?5.2:3.8,0,0,Math.PI*2); g.fill(); g.restore(); }
            }
          };
          // Pair-specific silhouettes: avoid the same generic particle halo for every fusion.
          if (key === 'fire+water') {
            for (let i=0;i<7;i++) { const a=now*0.7+i*0.82, px=x+Math.sin(a)*r*0.55, py=y-r*(0.25+(i%3)*0.18)-((now*32+i*17)%(r*1.3));
              g.globalAlpha=0.18+0.22*(i%3); g.strokeStyle=i%2?c1:c2; g.lineWidth=5+i%3*3; g.beginPath(); g.moveTo(px,py+r*.18); g.quadraticCurveTo(px+Math.sin(now*2+i)*r*.2,py-r*.1,px+Math.cos(a)*r*.12,py-r*.38); g.stroke(); }
          } else if (key === 'water+water' || key === 'nature+water' || key === 'earth+water') {
            for (let i=0;i<4;i++) { const rr=r*(0.35+i*.28), start=now*(key==='water+water'?1.5:0.9)+i*1.4; g.globalAlpha=.58-i*.1; g.lineWidth=3-i*.35; g.strokeStyle=i%2?c1:c2; g.beginPath(); g.arc(x,y,rr,start,start+Math.PI*(1.1+i*.18)); g.stroke(); }
            orbit(9,c2,r*1.18,1.25);
          } else if (key === 'earth+earth' || key === 'earth+fire' || key === 'bolt+earth') {
            g.globalAlpha=.85; g.strokeStyle=c2; g.lineWidth=3; g.shadowBlur=12;
            for (let i=0;i<12;i++) { const a=i*Math.PI/6+Math.sin(now*1.4+i)*.12, len=r*(.45+(i%3)*.16); g.beginPath(); g.moveTo(x+Math.cos(a)*r*.12,y+Math.sin(a)*r*.12); g.lineTo(x+Math.cos(a+.12)*len,y+Math.sin(a-.08)*len*.72); g.lineTo(x+Math.cos(a-.06)*len*1.18,y+Math.sin(a+.1)*len*.82); g.stroke(); }
            orbit(8,c1,r*1.28,.65,'rock');
          } else if (key === 'fire+fire' || key === 'fire+nature') {
            for (let i=0;i<9;i++) { const a=now*1.7+i*Math.PI*2/9, bx=x+Math.cos(a)*r*.25, by=y+Math.sin(a)*r*.2;
              g.globalAlpha=.72; g.fillStyle=i%2?c1:c2; g.beginPath(); g.moveTo(bx,by); g.quadraticCurveTo(bx+Math.cos(a+.6)*r*.55,by-r*.55,bx+Math.cos(a)*r*.78,by-r*(.9+.16*Math.sin(now*8+i))); g.quadraticCurveTo(bx+Math.cos(a-.5)*r*.22,by-r*.25,bx,by); g.fill(); }
            orbit(8,c2,r*1.18,1.0,'ember');
          } else if (key.includes('ice')) {
            for (let i=0;i<8;i++) { const a=now*0.7+i*Math.PI/4, rr=r*(0.38+(i%3)*0.2); g.globalAlpha=.7; g.strokeStyle=i%2?c1:c2; g.lineWidth=2.2; g.beginPath(); g.moveTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr); g.lineTo(x+Math.cos(a)*rr*1.55,y+Math.sin(a)*rr*1.55); g.lineTo(x+Math.cos(a+0.24)*rr*1.28,y+Math.sin(a+0.24)*rr*1.28); g.stroke(); }
          } else if (key.includes('bolt')) {
            g.globalAlpha=.68; g.strokeStyle=c2; g.lineWidth=1.8; g.shadowColor=c2; g.shadowBlur=11;
            for (let j=0;j<7;j++) { const a=now*2.4+j*Math.PI*2/7, ex=x+Math.cos(a)*r*1.42, ey=y+Math.sin(a)*r*.92; g.beginPath(); g.moveTo(x,y); g.lineTo(x+Math.cos(a+.12)*r*.48,y+Math.sin(a-.1)*r*.34); g.lineTo(ex,ey); g.stroke(); }
            orbit(8,c2,r*1.25,2.2);
          } else {
            orbit(9,c1,r*1.22,1.1,'leaf');
            for (let i=0;i<5;i++) { const a=now*.55+i*Math.PI*2/5; g.globalAlpha=.6; g.strokeStyle=c2; g.lineWidth=3; g.beginPath(); g.arc(x,y,r*(.35+i*.13),a,a+1.35); g.stroke(); }
          }
          g.restore();
        } else { fusionVisualKey = ''; }
      } else { fusionVisualKey = ''; }

      // Element-specific environmental reactions around each controlled hand, including glacial frost.
      const envNow = performance.now() * 0.001;
      tracks.forEach((tr, idx) => {
        const h = tr.hand; if (!h?.element) return;
        const { x, y, r } = h;
        g.save(); g.globalCompositeOperation = 'screen'; g.lineCap = 'round';
        if (h.element === 'water') {
          for (let n = 0; n < 3; n++) { const rr = r * (0.65 + n * 0.34 + 0.05 * Math.sin(envNow * 2 + n)); g.globalAlpha = 0.22 - n * 0.045; g.strokeStyle = n % 2 ? '#a6f3ff' : '#27bfff'; g.lineWidth = 2.5 - n * .45; g.beginPath(); g.ellipse(x, y, rr, rr * .58, envNow * .18 + n, 0, Math.PI * 2); g.stroke(); }
        } else if (h.element === 'earth') {
          g.globalAlpha = .32; g.strokeStyle = '#c99a5b'; g.lineWidth = 2;
          for (let n = 0; n < 7; n++) { const a = n * Math.PI * 2 / 7 + envNow * .08, d = r * (.6 + (n % 3) * .18); g.beginPath(); g.moveTo(x + Math.cos(a) * r * .18, y + Math.sin(a) * r * .18); g.lineTo(x + Math.cos(a + .12) * d, y + Math.sin(a - .08) * d * .7); g.lineTo(x + Math.cos(a - .05) * d * 1.2, y + Math.sin(a + .1) * d * .86); g.stroke(); }
        } else if (h.element === 'nature') {
          g.globalAlpha = .5; g.strokeStyle = '#79df83'; g.lineWidth = 2.2;
          for (let n = 0; n < 4; n++) { const a = envNow * .28 + n * Math.PI / 2; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + Math.cos(a) * r * .3, y + Math.sin(a) * r * .3, x + Math.cos(a + .4) * r * .9, y + Math.sin(a + .4) * r * .8, x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r); g.stroke(); const lx = x + Math.cos(a) * r * .8, ly = y + Math.sin(a) * r * .8; g.save(); g.translate(lx, ly); g.rotate(a); g.beginPath(); g.ellipse(0, 0, 5, 12, 0, 0, Math.PI * 2); g.fillStyle = '#8ff0a0'; g.fill(); g.restore(); }
        } else if (h.element === 'ice') {
          g.globalAlpha = .42; g.strokeStyle = '#b9f3ff'; g.shadowColor = '#8deaff'; g.shadowBlur = 16; g.lineWidth = 2;
          for (let n = 0; n < 8; n++) { const a = envNow * .32 + n * Math.PI / 4, d = r * (.72 + .08 * Math.sin(envNow * 2 + n)); g.beginPath(); g.moveTo(x + Math.cos(a) * r * .18, y + Math.sin(a) * r * .18); g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); g.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); g.lineTo(x + Math.cos(a + .18) * d * .78, y + Math.sin(a + .18) * d * .78); g.stroke(); }
        } else if (h.element === 'fire') {
          g.globalAlpha = .18; g.strokeStyle = '#ff9b35'; g.lineWidth = 3;
          for (let n = 0; n < 3; n++) { const rr = r * (1 + n * .3 + .06 * Math.sin(envNow * 5 + n)); g.beginPath(); g.ellipse(x, y, rr, rr * .72, 0, 0, Math.PI * 2); g.stroke(); }
        }
        g.restore();
      });

      // Ability modes: shield, portal and arena target.
      const ability = settings.current.ability || 'charge';
      const active = tracks.map(t => t.hand).filter(h => h?.element);
      const nowAbility = performance.now() * .001;
      if (ability === 'shield' && active.length) {
        // A curved, hand-anchored force field with a real hex-cell surface (not just outline rings).
        const a = active[0], b = active[1] || { x: a.x, y: a.y + a.r * 1.35 };
        const cx = (a.x + b.x) / 2;
        const span = active.length > 1 ? Math.hypot(a.x - b.x, a.y - b.y) : a.r * 1.65;
        const w = Math.max(92, span * (active.length > 1 ? .72 : .92) + a.r * .55);
        const hh = Math.max(76, Math.min(190, w * .62));
        const cy = (a.y + b.y) / 2 - hh * .22;
        const pulse = .5 + .5 * Math.sin(nowAbility * 3.4);
        const shieldPath = () => {
          g.beginPath(); g.moveTo(cx - w, cy + hh * .16);
          g.quadraticCurveTo(cx - w * .96, cy - hh * .68, cx, cy - hh);
          g.quadraticCurveTo(cx + w * .96, cy - hh * .68, cx + w, cy + hh * .16);
          g.quadraticCurveTo(cx + w * .82, cy + hh * .68, cx, cy + hh * .92);
          g.quadraticCurveTo(cx - w * .82, cy + hh * .68, cx - w, cy + hh * .16);
          g.closePath();
        };
        g.save(); g.globalCompositeOperation = 'source-over';
        shieldPath();
        const field = g.createLinearGradient(cx - w, cy - hh, cx + w, cy + hh);
        field.addColorStop(0, 'rgba(49,151,224,0.10)'); field.addColorStop(.5, 'rgba(116,225,255,0.20)'); field.addColorStop(1, 'rgba(63,115,226,0.10)');
        g.fillStyle = field; g.fill();
        g.save(); shieldPath(); g.clip();
        const cell = Math.max(26, Math.min(38, w / 8));
        g.lineWidth = 1.05; g.strokeStyle = 'rgba(126,224,255,0.48)'; g.shadowBlur = 0;
        for (let row = -Math.ceil(hh / (cell * .98)); row <= Math.ceil(hh / (cell * .98)); row++) {
          const yy = cy + row * cell * .98;
          for (let col = -Math.ceil(w / (cell * 1.72)); col <= Math.ceil(w / (cell * 1.72)); col++) {
            const xx = cx + col * cell * 1.72 + (row & 1) * cell * .86;
            const phase = nowAbility * 2.1 + col * .7 + row * .45;
            g.globalAlpha = .24 + .20 * (.5 + .5 * Math.sin(phase));
            g.beginPath();
            for (let k = 0; k < 6; k++) { const ang = Math.PI / 3 * k + Math.PI / 6; const px = xx + Math.cos(ang) * cell * .72, py = yy + Math.sin(ang) * cell * .72; if (!k) g.moveTo(px, py); else g.lineTo(px, py); }
            g.closePath(); g.stroke();
          }
        }
        // A travelling energy ripple gives the shield a responsive, powered surface.
        const rippleX = cx + Math.sin(nowAbility * 1.35) * w * .48;
        const ripple = g.createRadialGradient(rippleX, cy, 2, rippleX, cy, hh * .8);
        ripple.addColorStop(0, 'rgba(174,246,255,0.22)'); ripple.addColorStop(1, 'rgba(104,190,255,0)');
        g.globalAlpha = .9; g.fillStyle = ripple; g.fillRect(cx - w, cy - hh, w * 2, hh * 2);
        g.restore();
        shieldPath(); g.lineWidth = 3.2; g.strokeStyle = 'rgba(126,224,255,0.92)'; g.shadowColor = '#54c9ff'; g.shadowBlur = 17 + pulse * 10; g.stroke();
        g.globalAlpha = .55; g.lineWidth = 1; g.strokeStyle = '#d4f8ff'; g.shadowBlur = 5;
        g.beginPath(); g.moveTo(cx - w * .76, cy - hh * .08); g.quadraticCurveTo(cx, cy - hh * .86, cx + w * .76, cy - hh * .08); g.stroke();
        // Small anchor nodes connect the force field to the user's hands.
        [a, ...(active.length > 1 ? [b] : [])].forEach(hand => { g.globalAlpha = .9; g.beginPath(); g.arc(hand.x, hand.y, 7 + pulse * 3, 0, Math.PI * 2); g.fillStyle = '#b9f5ff'; g.shadowColor = '#53caff'; g.shadowBlur = 16; g.fill(); });
        g.restore();
      } else if (ability === 'portal') {
        const a = active[0], b = active[1]; const cx = a && b ? (a.x + b.x) / 2 : W / 2, cy = a && b ? (a.y + b.y) / 2 : H / 2; const rr = Math.min(150, Math.max(58, a && b ? Math.hypot(a.x - b.x, a.y - b.y) * .34 : Math.min(W, H) * .16));
        g.save(); g.translate(cx, cy); g.globalCompositeOperation = 'screen';
        for (let n = 0; n < 4; n++) { g.save(); g.rotate(nowAbility * (n % 2 ? -.42 : .42) + n * .7); g.globalAlpha = .65 - n * .1; g.strokeStyle = n % 2 ? '#6eeaff' : '#a58bff'; g.shadowColor = g.strokeStyle; g.shadowBlur = 20; g.lineWidth = n ? 2 : 4; g.beginPath(); g.ellipse(0, 0, rr * (1 + n * .12), rr * (.48 + n * .055), 0, 0, Math.PI * 2); g.stroke(); g.restore(); }
        g.globalAlpha = .34; g.fillStyle = '#4c66cf'; const grad = g.createRadialGradient(0, 0, 2, 0, 0, rr); grad.addColorStop(0, '#b4fbff88'); grad.addColorStop(.5, '#5c6dff55'); grad.addColorStop(1, '#18204b00'); g.fillStyle = grad; g.beginPath(); g.ellipse(0, 0, rr, rr * .48, 0, 0, Math.PI * 2); g.fill(); g.restore();
      } else if (ability === 'arena') {
        const pulse = .5 + .5 * Math.sin(nowAbility * 3.2), rr = Math.min(72, Math.min(W, H) * .12);
        g.save(); g.globalCompositeOperation = 'screen'; g.translate(W / 2, H / 2); g.strokeStyle = '#8d9dff'; g.shadowColor = '#6d78ff'; g.shadowBlur = 20;
        for (let n = 0; n < 5; n++) { g.globalAlpha = .16 - n * .02; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, Math.min(W, H) * (.22 + n * .055), Math.min(W, H) * (.09 + n * .025), 0, 0, Math.PI * 2); g.stroke(); }
        g.globalAlpha = .8; g.strokeStyle = '#a9a0ff'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, rr * (1.05 + pulse * .12), 0, Math.PI * 2); g.stroke();
        g.globalAlpha = .52; g.fillStyle = '#8f7cff'; g.beginPath(); g.arc(0, 0, rr * .72, 0, Math.PI * 2); g.fill();
        g.globalAlpha = .92; g.strokeStyle = '#e4dcff'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, rr * .42, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = .9; g.fillStyle = '#f0ecff'; g.beginPath(); g.arc(0, 0, 5 + pulse * 3, 0, Math.PI * 2); g.fill();
        g.globalAlpha = .8; g.fillStyle = '#d7d2ff'; g.font = '600 11px sans-serif'; g.textAlign = 'center'; g.fillText('THROW ELEMENTS AT THE CORE', 0, Math.min(H * .32, 190)); g.restore();
      }
    }

    function loop(now) {
      if (dead) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
      const W = overlay.clientWidth, H = overlay.clientHeight, low = settings.current.low;
      const graphics = settings.current.graphics || 'high';
      if (size !== `${W},${H},${low},${graphics}`) {
        size = `${W},${H},${low},${graphics}`;
        const pixelRatio = scene.resize(W, H, low, graphics);
        overlay.width = Math.round(W * pixelRatio); overlay.height = Math.round(H * pixelRatio);
        g.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      }
      if (video.readyState >= 2 && video.currentTime !== videoTime && now - lastDetectAt >= detectInterval) {
        lastDetectAt = now;
        videoTime = video.currentTime;
        try { detect(now, W, H); } catch (e) { setError(fail(e)); stop(); return; }
      }
      tracks.slice(0, settings.current.handMode === 'four' ? 4 : 2).forEach((tr, i) => {
        if (now - tr.seen > 620) { tr.hand = null; tr.pinch = false; tr.wasPinching = false; tr.pinchPath = []; tr.charge = 0; tr.stable = { active: null }; }
        else {
          const { pts, c } = tr.found;
          const target = tr.pinch ? { x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 } : c;
          const prev = tr.hand || target, k = 1 - Math.exp(-dt * (tr.pinch ? 42 : 25));
          const x = prev.x + (target.x - prev.x) * k, y = prev.y + (target.y - prev.y) * k;
          const vx = (x - prev.x) / Math.max(dt, 0.001), vy = (y - prev.y) / Math.max(dt, 0.001);
          const r = Math.max(35, Math.min(160, Math.hypot(pts[9].x - pts[0].x, pts[9].y - pts[0].y)));
          tr.hand = { x, y, px: prev.x, py: prev.y, vx, vy, r: prev.r ? prev.r + (r - prev.r) * k : r, element: tr.stable.active, pinch: tr.pinch, charge: tr.charge };
        }
        const el = tr.hand?.element;
        sound.set(i, el, !!el && !settings.current.muted);
      });
      projectiles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.992, dt * 60); p.vy *= Math.pow(0.992, dt * 60); p.life -= dt; });
      for (let i = projectiles.length - 1; i >= 0; i--) { const p = projectiles[i]; if (p.life <= 0 || p.x < -100 || p.x > W + 100 || p.y < -100 || p.y > H + 100) projectiles.splice(i, 1); }
      // In Arena mode, launched elements can strike the central target for a focused impact burst.
      if (settings.current.ability === 'arena') {
        const targetX = W / 2, targetY = H / 2, targetR = Math.min(72, Math.min(W, H) * 0.12);
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const p = projectiles[i];
          if (Math.hypot(p.x - targetX, p.y - targetY) < targetR + p.r * 0.45) {
            fusionBurst = { x: p.x, y: p.y, r: p.r * 2.5, a: p.element, b: p.element, until: now + 850 };
            arenaCombo = (now - lastArenaHit < 2400) ? arenaCombo + 1 : 1; lastArenaHit = now; arenaScore += 100 + Math.min(250, arenaCombo * 25);
            projectiles.splice(i, 1);
            if (!settings.current.muted) sound.fusion(`${p.element}+${p.element}`, true);
            break;
          }
        }
      }
      if (projectiles.length >= 2) {
        const p = projectiles[0], q = projectiles[1];
        if (Math.hypot(p.x - q.x, p.y - q.y) < p.r + q.r + 28) {
          const a = p.element, b = q.element, key = [a, b].sort().join('+');
          fusionBurst = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, r: Math.max(p.r, q.r) * 2.2, a, b, until: now + 850 };
          projectiles.splice(0, 2);
          if (!settings.current.muted) sound.fusion(key, true);
        }
      }
      if (now - lastRenderAt >= renderInterval) {
        lastRenderAt = now;
        const activeHands = tracks.slice(0, settings.current.handMode === 'four' ? 4 : 2).map(t => t.hand);
        mergedState = scene.frame(activeHands, now / 1000, dt, low, projectiles, fusionBurst && now < fusionBurst.until ? fusionBurst : null);
        const fusionKey = activeHands.map(h => h?.element || '').filter(Boolean).sort().join('+');
        sound.fusion(fusionKey, mergedState && !settings.current.muted);
        draw(W, H);
        frames++;
      }
      if (now - hudAt > 250) {
        setHud({
          fps: Math.round(frames * 1000 / (now - hudAt)), merged: mergedState, calibrating: !!calibration.current,
          hands: tracks.slice(0, settings.current.handMode === 'four' ? 4 : 2).map(t => t.hand && { element: t.stable.active, raw: t.raw, confidence: t.confidence, pinch: t.pinch, charge: t.charge }),
          arenaScore, arenaCombo,
        });
        hudAt = now; frames = 0;
      }
    }

    function stop() {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach(t => t.stop());
      landmarker?.close(); scene?.dispose(); sound?.close();
      landmarker = scene = sound = stream = null;
      video.srcObject = null;
    }

    start().catch(e => { if (!dead) { stop(); setError(fail(e)); } });
    return () => { dead = true; document.removeEventListener('pointerdown', unlockAudio); document.removeEventListener('keydown', unlockAudio); stop(); };
  }, [deviceId, retryToken]);

  const recalibrate = () => (calibration.current = { until: performance.now() + 3000, samples: [] });
  const resetCal = () => (cal.current = { ...defaultCal });
  return { status, error, hud, devices, recalibrate, resetCal };
}
