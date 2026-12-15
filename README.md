# ELEMENTX — Six-Element Hand-Controlled Experience

ELEMENTX is a browser-based elemental interaction prototype built with React, Three.js and MediaPipe Hand Landmarker. Camera frames and hand landmarks are processed locally in the browser; the project does not upload or store webcam video.

## Launch page
The opening screen introduces the six elements, explains the hand-control flow, and lets visitors choose Lite (two hands) or Pro (four hands) before entering the experience. The page is responsive and includes page metadata and a custom favicon for deployment.

## Run locally
1. Extract the ZIP into a folder.
2. Open a terminal in the `elementx_dual` project folder.
3. Run `npm install`.
4. Run `npm run dev` and open the localhost URL printed by Vite.

Use Chrome or Edge over `localhost` or HTTPS and allow camera access.

## Deploy
The project is configured for Vercel and Netlify. Import the repository into Vercel and keep the detected Vite settings (`npm run build`, output folder `dist`). The included hosting configuration sets the camera permission policy required by the experience. The deployed site must use HTTPS for camera access.

## Elements and gestures
- **Fire:** raise index, middle and ring fingers; fold the little finger and tuck the thumb.
- **Water:** open palm with all fingers spread.
- **Lightning:** V sign with index and middle fingers raised.
- **Earth:** closed fist.
- **Nature:** Bloom sign — raise thumb, index, middle and ring fingers; fold the little finger.
- **Ice:** raise only the index finger.

Gesture recognition uses confidence scoring and a short stability window to reduce accidental element switching. A brief tracking grace period helps avoid effects blinking off during momentary landmark loss.

## Fusion system
All 21 two-element combinations have a named fusion, dedicated audio sample and pair-specific 3D sculpture. The models are designed as distinct objects — for example, steam clouds, plasma core, magma fragments, storm cloud, tectonic plates, living blooms, crystal clusters and glacial forms — rather than relying on a single generic ring effect.

## Abilities
- **Charge:** pinch and hold to charge an element.
- **Catch and throw:** pinch an element, move your hand to aim, then release with a swipe.
- **Shield:** create a curved, hand-anchored force field with a reduced-cost animated hex surface.
- **Portal:** activate a portal effect between the active hands.
- **Arena:** throw elements at the central target to build score and combo.

## Tracking profiles
- **Lite:** two-hand tracking, tuned for responsive everyday use.
- **Pro:** four-hand tracking, with a lower particle budget per hand to help control rendering cost.

The camera requests a 640×360-class feed. Rendering is paced independently from hand detection, and particle emission adapts to frame time. The FPS readout is available in the experience.

## Audio
The project includes 39 original pre-rendered WAV samples: six element activation sounds, six element loops, six throw sounds and 21 fusion sounds. After the first interaction, essential element sounds are prioritised and fusion samples are warmed gradually in the background, reducing the initial burst of simultaneous audio downloads and decoding. These are designed sound effects, not field recordings.

## Notes
- The first launch may take a little longer while the MediaPipe model and audio samples load.
- Camera and audio permissions are controlled by the browser.
- Performance depends on the computer, browser, webcam and whether GPU inference is available. Lite mode is recommended when prioritising responsiveness.
