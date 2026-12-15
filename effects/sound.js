// ELEMENTX sample-based audio engine.
// Samples are decoded once after the user's explicit interaction, then played
// through Web Audio so fusion impacts and throws do not wait for HTMLAudio's
// per-instance network startup.
const BASE = '/audio/';
const ELEMENTS = ['fire', 'water', 'earth', 'bolt', 'nature', 'ice'];
const PAIRS = [
  'bolt-bolt','bolt-earth','bolt-fire','bolt-ice','bolt-nature','bolt-water',
  'earth-earth','earth-fire','earth-ice','earth-nature','earth-water',
  'fire-fire','fire-ice','fire-nature','fire-water',
  'ice-ice','ice-nature','ice-water','nature-nature','nature-water','water-water',
];
const ASSETS = [
  ...ELEMENTS.flatMap(e => [`${e}-cast`, `${e}-loop`, `${e}-throw`]),
  ...PAIRS.map(pair => `fusion-${pair}`),
  'silence',
];

export function createSound() {
  const voices = Array.from({ length: 4 }, () => ({ element: null, loop: null, loadingElement: null }));
  const oneShots = new Set();
  const buffers = new Map();
  const loading = new Map();
  let context = null;
  let unlocked = false;
  let disposed = false;
  let lastFusion = '';
  let fusionCooldown = 0;
  let preloadTimer = 0;

  function getContext() {
    if (context) return context;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    context = new AudioContextClass({ latencyHint: 'interactive' });
    return context;
  }

  function loadBuffer(name) {
    if (buffers.has(name)) return Promise.resolve(buffers.get(name));
    if (loading.has(name)) return loading.get(name);
    const ctx = getContext();
    if (!ctx) return Promise.resolve(null);
    const task = fetch(`${BASE}${name}.wav`)
      .then(response => {
        if (!response.ok) throw new Error(`Audio sample not found: ${name}`);
        return response.arrayBuffer();
      })
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(buffer => { buffers.set(name, buffer); loading.delete(name); return buffer; })
      .catch(error => { loading.delete(name); return null; });
    loading.set(name, task);
    return task;
  }

  function play(name, volume = 0.8, rate = 1) {
    if (!unlocked || disposed) return;
    const ctx = getContext();
    if (!ctx) {
      const audio = new Audio(`${BASE}${name}.wav`);
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.playbackRate = rate;
      oneShots.add(audio);
      const cleanup = () => oneShots.delete(audio);
      audio.addEventListener('ended', cleanup, { once: true });
      audio.play().catch(cleanup);
      return;
    }
    loadBuffer(name).then(buffer => {
      if (!buffer || disposed || !unlocked) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      gain.gain.value = Math.max(0, Math.min(1, volume));
      source.connect(gain).connect(ctx.destination);
      oneShots.add(source);
      source.onended = () => { oneShots.delete(source); source.disconnect(); gain.disconnect(); };
      try { source.start(0); } catch { oneShots.delete(source); }
    });
  }

  function stopLoop(voice) {
    if (voice.loop) {
      try { voice.loop.stop(); } catch {}
      try { voice.loop.disconnect(); } catch {}
    }
    voice.loop = null;
    voice.loadingElement = null;
  }

  function startLoop(voice, element) {
    if (!unlocked || !element || disposed || voice.loop || voice.loadingElement === element) return;
    const ctx = getContext();
    if (!ctx) return;
    voice.loadingElement = element;
    loadBuffer(`${element}-loop`).then(buffer => {
      if (!buffer || disposed || !unlocked || voice.element !== element || voice.loadingElement !== element || voice.loop) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = ({ fire: .14, water: .12, earth: .10, bolt: .075, nature: .10, ice: .085 })[element] || .1;
      source.connect(gain).connect(ctx.destination);
      voice.loop = source;
      voice.loadingElement = null;
      try { source.start(0); } catch { voice.loop = null; }
    });
  }

  async function unlock() {
    if (disposed || unlocked) return;
    unlocked = true;
    const ctx = getContext();
    if (!ctx) return;
    try { await ctx.resume(); } catch {}
    // Prioritise elemental cast/loop samples first. Loading all 39 files at once
    // can create a noticeable network/decode burst on mid-range laptops.
    const priority = ELEMENTS.flatMap(element => [`${element}-cast`, `${element}-loop`]);
    await Promise.allSettled(priority.map(loadBuffer));
    voices.forEach(voice => {
      if (voice.element) {
        play(`${voice.element}-cast`, .66);
        startLoop(voice, voice.element);
      }
    });
    // Warm fusion samples gradually after the essential sounds are ready.
    const fusionQueue = PAIRS.map(pair => `fusion-${pair}`);
    const warmNext = () => {
      if (disposed || !unlocked || fusionQueue.length === 0) return;
      loadBuffer(fusionQueue.shift());
      preloadTimer = window.setTimeout(warmNext, 180);
    };
    preloadTimer = window.setTimeout(warmNext, 250);
  }

  function set(index, element, on) {
    const voice = voices[index];
    if (!voice) return;
    const activeElement = on && ELEMENTS.includes(element) ? element : null;
    if (activeElement !== voice.element) {
      stopLoop(voice);
      voice.element = activeElement;
      if (activeElement && unlocked) {
        play(`${activeElement}-cast`, .66);
        startLoop(voice, activeElement);
      }
    } else if (activeElement && unlocked) {
      startLoop(voice, activeElement);
    }
  }

  function fusion(key, active) {
    const now = performance.now();
    if (active && key) {
      const normalized = key.split('+').sort().join('-');
      if (normalized !== lastFusion && now >= fusionCooldown) {
        play(`fusion-${normalized}`, .74);
        lastFusion = normalized;
        fusionCooldown = now + 1350;
      }
    } else {
      lastFusion = '';
    }
  }

  function throwSound(element) {
    if (ELEMENTS.includes(element)) play(`${element}-throw`, .72);
  }

  function close() {
    disposed = true;
    unlocked = false;
    if (preloadTimer) window.clearTimeout(preloadTimer);
    voices.forEach(stopLoop);
    oneShots.forEach(source => {
      try { source.stop?.(); } catch {}
      try { source.pause?.(); } catch {}
      try { source.disconnect?.(); } catch {}
      if ('src' in source) source.src = '';
    });
    oneShots.clear();
    buffers.clear();
    if (context) context.close().catch(() => {});
    context = null;
  }

  return { unlock, set, fusion, throw: throwSound, close };
}
