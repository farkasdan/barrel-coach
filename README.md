# Tube Trainer

First-person tube-riding trainer for Apple Vision Pro (WebXR in Safari, hand tracking). `docs/index.html` is the whole app: one file, no network calls.

**Run it on Vision Pro:** host `docs/index.html` on any HTTPS address, open it in Safari, choose *Enter the water*, allow hand tracking.

**In the water**
- Lie on a mat, sit, or stand. Posture is read when the countdown ends.
- Look over your shoulder to read the wave. Paddle: pull each hand from in front of you back to your hip.
- When it picks you up: get to your feet (lying) or pinch both hands together in time (sitting/standing).
- Riding: lean toward or away from the wall to change height; weight forward = speed; weight back or a hand reaching to the wall = stall; crouch under the lip.

**Clear about 2 m around you**, and keep the mat flat and non-slip.

Code: `src/wave.js` wave shape, `src/sim.js` physics and scoring, `src/app.js` input and session, `src/render.js` visuals.
`npm run build`, `npm test`; `node test/xr.cjs <outdir> seated|lying|standing full|tube right|left` runs a session in an emulated headset.
