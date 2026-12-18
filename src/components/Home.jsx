import { useState } from 'react';
import { ELEMENTS } from '../utils/elements.js';

const ELEMENT_ORDER = ['fire', 'water', 'bolt', 'earth', 'nature', 'ice'];
const GLYPHS = { fire: '♨', water: '◉', bolt: 'ϟ', earth: '⬡', nature: '❀', ice: '✧' };

export default function Home({ onEnter }) {
  const [mode, setMode] = useState('two');
  const [activeElement, setActiveElement] = useState('fire');

  return (
    <main className="home home-v2">
      <div className="home-aurora aurora-one" aria-hidden="true" />
      <div className="home-aurora aurora-two" aria-hidden="true" />
      <div className="home-grid" aria-hidden="true" />
      <div className="motes" aria-hidden="true">
        {Array.from({ length: 34 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${-i * 0.7}s`, background: Object.values(ELEMENTS)[i % 6].color }} />
        ))}
      </div>

      <div className="launch-shell">
        <nav className="launch-nav" aria-label="Main navigation">
          <a className="nav-brand" href="#top" aria-label="ELEMENTX home"><span>✦</span> ELEMENT<b>X</b></a>
          <div className="nav-links">
            <a href="#elements">Elements</a>
            <a href="#how-it-works">How it works</a>
            <a href="#experience">Experience</a>
          </div>
          <span className="nav-status"><i /> LIVE INTERACTIVE</span>
        </nav>

        <section className="launch-hero" id="top">
          <div className="hero-copy">
            <div className="eyebrow"><span /> A NEW WAY TO PLAY WITH THE ELEMENTS</div>
            <h1>CONTROL THE<br /><span>UNCONTROLLABLE.</span></h1>
            <p className="hero-lede">Your hands. Six elements. Twenty-one fusion paths.<br className="desktop-break" /> Step into a world where movement becomes power.</p>
            <div className="hero-actions">
              <a className="hero-primary" href="#experience">ENTER THE CHAMBER <b>↗</b></a>
              <a className="hero-secondary" href="#how-it-works">DISCOVER HOW IT WORKS <span>↓</span></a>
            </div>
            <div className="hero-proof">
              <span><b>06</b> ELEMENTS</span><i />
              <span><b>21</b> FUSIONS</span><i />
              <span><b>02</b> PLAY MODES</span>
            </div>
            <div className="element-focus" style={{ '--focus': ELEMENTS[activeElement].color }} aria-live="polite">
              <span className="focus-glyph">{GLYPHS[activeElement]}</span>
              <div><small>ELEMENT SELECTED</small><strong>{ELEMENTS[activeElement].name}</strong><p>{ELEMENTS[activeElement].sign} <span>·</span> {ELEMENTS[activeElement].how}</p></div>
              <span className="focus-index">0{ELEMENT_ORDER.indexOf(activeElement)+1} / 06</span>
            </div>
          </div>
          <div className="hero-art" aria-label="Six elemental energy forms surrounding a glowing central core">
            <div className="hero-orbit orbit-outer" />
            <div className="hero-orbit orbit-middle" />
            <div className="hero-orbit orbit-inner" />
            <div className="hero-core"><span>✦</span><small>ELEMENT<br />ENGINE</small></div>
            {ELEMENT_ORDER.map((key, i) => (
              <button type="button" className={`orbit-element orbit-element-${key} ${activeElement === key ? 'is-active' : ''}`} key={key} style={{ '--c': ELEMENTS[key].color, '--i': i }} onClick={() => setActiveElement(key)} aria-label={`Explore ${ELEMENTS[key].name}`} aria-pressed={activeElement === key}>
                <span>{GLYPHS[key]}</span>
              </button>
            ))}
            <div className="hero-art-caption"><i /> SELECT AN ORBITING ELEMENT</div>
          </div>
        </section>

        <section className="experience-panel" id="experience">
          <div className="panel-heading">
            <div><span className="section-overline">01 / CHOOSE YOUR SETUP</span><h2>HOW WILL YOU PLAY?</h2></div>
            <p>Start simple, then bring another pair of hands into the arena.</p>
          </div>
          <div className="mode-cards">
            <button className={`mode-card ${mode === 'two' ? 'selected' : ''}`} onClick={() => setMode('two')} aria-pressed={mode === 'two'}>
              <span className="mode-card-top"><strong>SOLO EXPERIENCE</strong><span className="mode-index">01</span></span>
              <span className="mode-number">02 <small>HANDS</small></span>
              <span className="mode-desc">A focused experience built for one person. Learn the gestures and master your elemental control.</span>
              <span className="mode-foot">LITE MODE <i>·</i> RECOMMENDED START</span>
              <span className="mode-check">✓</span>
            </button>
            <button className={`mode-card ${mode === 'four' ? 'selected' : ''}`} onClick={() => setMode('four')} aria-pressed={mode === 'four'}>
              <span className="mode-card-top"><strong>DUAL EXPERIENCE</strong><span className="mode-index">02</span></span>
              <span className="mode-number">04 <small>HANDS</small></span>
              <span className="mode-desc">Bring a second person into the experience. More hands mean more combinations and a higher system load.</span>
              <span className="mode-foot">PRO MODE <i>·</i> HIGHER PERFORMANCE LOAD</span>
              <span className="mode-check">✓</span>
            </button>
          </div>
          <button className="launch-button" onClick={() => onEnter(mode)}>
            <span><small>YOUR CHAMBER IS READY</small> INITIALIZE {mode === 'two' ? 'SOLO' : 'DUAL'} EXPERIENCE</span><b>↗</b>
          </button>
          <p className="camera-note"><span>◉</span> Camera permission is required. Hand tracking is processed locally in your browser.</p>
        </section>

        <section className="elements-panel" id="elements">
          <div className="section-heading">
            <div><span className="section-overline">02 / THE ELEMENTAL SYSTEM</span><h2>SIX FORCES. ENDLESS POSSIBILITIES.</h2></div>
            <p>Each force has its own gesture, personality and visual identity.</p>
          </div>
          <div className="element-grid element-grid-v2">
            {ELEMENT_ORDER.map(key => {
              const element = ELEMENTS[key];
              return <article key={key} className={`element-tile element-${key}`} style={{ '--c': element.color }}>
                <span className="element-glyph glyph">{GLYPHS[key]}</span>
                <div><h3>{element.name}</h3><span>{element.sign}</span></div>
                <i className="tile-corner" />
              </article>;
            })}
          </div>
          <div className="fusion-callout"><span className="fusion-symbol">✣</span><div><strong>THE ART OF FUSION</strong><p>Combine two elemental forces to unleash one of 21 unique fusion effects.</p></div><span className="fusion-count">21 <small>COMBINATIONS</small></span></div>
        </section>

        <section className="how-panel" id="how-it-works">
          <div className="section-heading">
            <div><span className="section-overline">03 / YOUR HANDS ARE THE CONTROLLER</span><h2>THREE STEPS TO TAKE CONTROL.</h2></div>
            <p>No controller. No extra hardware. Just a camera and your movement.</p>
          </div>
          <div className="steps-grid">
            <article><span className="step-no">01</span><div className="step-icon">◉</div><h3>ALLOW CAMERA</h3><p>Use a laptop or desktop camera and allow browser access when prompted.</p></article>
            <article><span className="step-no">02</span><div className="step-icon">✋</div><h3>FORM A GESTURE</h3><p>Choose an element with its unique hand sign. Keep your hand visible to the camera.</p></article>
            <article><span className="step-no">03</span><div className="step-icon">✧</div><h3>CHARGE & RELEASE</h3><p>Pinch to catch and charge your element, then move and release to launch it.</p></article>
          </div>
        </section>

        <footer className="launch-footer">
          <a className="nav-brand" href="#top"><span>✦</span> ELEMENT<b>X</b></a>
          <p>BUILT FOR CURIOSITY. POWERED BY MOVEMENT.</p>
          <span>CAMERA DATA STAYS ON YOUR DEVICE</span>
        </footer>
      </div>
    </main>
  );
}
