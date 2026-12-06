# Gesture Orchestra - Design

Working name: **AirTaal** (my call, easy to change).

## Intent

A browser app where you stand in front of your camera and play an Indian ensemble (tabla, dhol, shehnai, tanpura, sitar) with your hands, head and body.
The instruments are drawn on the main screen in front of you, inside an animated themed backdrop (a "function" template such as a classical baithak or a wedding baraat), and they react visibly when you play them.
The rhythm cycle is visualized live as SVG-style graphics.
There are two modes: a free **Jam** that always sounds good, and a **Play-along** where you follow a rhythm or song and the app shows whether you played it right.
One tap records a short vertical clip with sound, ready to post.

The point is virality, mainly on Twitter/X and also Instagram/TikTok, starting with a hackathon demo soon.
Research found many webcam music demos (Gesture Synth, gesture.live, Semi-Conductor, Motion Muse, AirBand), but none combine Indian instruments, festive templates, on-screen instruments, a play-along score and built-in clip recording.
The demos that spread are the ones that hand people a postable video, so the recorded clip is the product.

## Goals

- Open a link, allow the camera, and be making music within 5 seconds, with no explanation needed.
- One person is tracked in full: head, body pose and both hands with fingers.
- The instruments are visible on screen and you play them by striking toward them.
- Jam mode: anything you do sounds musical (on beat, in key).
- Play-along mode: cues show what to hit; the app scores each hit and shows a result.
- Record a 9:16 clip (camera + backdrop + instruments + visuals + audio, plus the score in Play-along) and share or download it in one tap.
- Several templates, each with its own look, instruments, tala and tempo.
- Everything runs on the device, with no account. The only network write is an opt-in, per-clip submission to the shared gallery (decided by Sagar, 2026-12-06).
- Works on desktop Chrome/Safari/Edge, and on phones propped up with the person standing back.

## Non-goals (v1)

- More than one person in frame.
- Multiplayer over the network. The local peer-to-peer jam room is v2. v1 keeps the engine event-based so v2 can plug in remote players without a rewrite.
- AI-generated audio (MusicGen and similar). Too slow for live play.
- A one-handed, phone-in-hand gesture set.
- Accounts, galleries, cloud storage, leaderboards.
- Copyrighted songs. Play-along uses traditional thekas and original compositions only.

## Anti-goals (failure even if it technically works)

- Any sound landing audibly off the beat in Jam mode.
- Play-along judging a correctly timed hit as a miss because of camera latency.
- Visuals dropping below about 30 fps on a mid-range laptop.
- Camera video leaving the device, or any recording leaving it without the user's explicit per-clip consent.
- A recorded clip that looks worse than what the user saw live.
- Gestures that need a tutorial to discover.

## Constraints

- Camera tracking (MediaPipe) sees about 30 frames a second, so gesture-to-recognition latency is 30-100 ms.
  In Jam mode, strikes are quantized to the next sixteenth note, which hides the latency and keeps everything on beat.
  In Play-along, hits are judged after subtracting a measured latency offset (see Calibration), with timing windows wide enough for 30 fps tracking.
- Browsers start audio only after a user tap, so the first screen has a single "Start" button that unlocks audio and requests the camera.
- Full-body tracking means the person stands back from the camera; on phones the app asks them to prop the phone up.
- Instrument sound licensing: only self-made, synthesized, or CC0/permissively licensed samples may ship, each with its license recorded in the repo.
- Demo soon: build in thin layers so a complete, recordable experience exists early (see Build order).

## Approaches considered

- **A. Browser app (chosen).** MediaPipe + Web Audio + canvas/SVG + MediaRecorder. A link is what spreads, and this is the stack all comparable demos use.
- **B. Python desktop app (OpenCV + MediaPipe + pygame).** Fast to prototype, but needs an install, which kills sharing.
- **C. Native iOS app.** Smoother tracking and audio, but App Store and install friction, and harder generative visuals.

Sagar picked A.

## Decisions from Sagar

- Shared public gallery of recordings, with opt-in per-clip submission and a consent box (2026-12-06).

- Browser app.
- Hackathon demo soon: thin layers first.
- One person, tracked in full (head, hands, body), with the instruments drawn on the main screen.
- Both modes: Jam (always sounds good) and Play-along (feedback on whether you played it right).
- Recording is required.
- Licensed CC0/permissive samples are allowed when generated sounds are not good enough.

## Design

### Stack (my calls)

- Vite + TypeScript, no UI framework (one main screen plus small overlays). Plain DOM for controls.
- `@mediapipe/tasks-vision`: PoseLandmarker (lite model, body and head) and HandLandmarker (2 hands, finger detail), GPU delegate, with models and WASM self-hosted so it works offline.
  If running both is too slow on a device, fall back to pose only (pose gives wrists and head; strikes still work, pinch does not).
- Raw Web Audio API with our own lookahead scheduler for full control over timing.
- Canvas 2D for the composited output; templates and instruments authored as SVG files.
- MediaRecorder for clips.
- Vitest for unit tests, Playwright for end-to-end tests with Chromium's fake camera fed from a recorded video file.
- Static hosting (Vercel or any static host).

### Module layout

```
src/
  main.ts            boot, start screen, mode select, wiring
  camera/            getUserMedia, mirrored video element
  tracking/          Pose + Hand landmarkers -> per-frame body model
  gestures/          body model -> smoothed features -> intent events
  engine/            clock, scheduler, tala + pattern sequencer, mixer
  instruments/       per-instrument voices (sample or synth), sample loader
  modes/             jam.ts, playalong.ts (charts, judging, scoring)
  templates/         template definitions (look + sound + tala + tempo)
  render/            compositor, on-screen instruments, tala ring, cues, effects
  record/            MediaRecorder pipeline, share/download
  ui/                start screen, template/mode picker, record, results
```

Data flow is one direction: tracking -> gestures -> intent events -> mode -> engine -> (audio out + note events) -> render.
Intent events are plain objects (`{type: "strike", target: "dayan", strength: 0.9, t}`), so v2 can send the same events over the network.

### On-screen instruments

Each template places 2-3 instruments on the stage in front of the person, drawn as SVG art at fixed positions relative to the person's tracked shoulders and hips (so they stay reachable whatever the distance from the camera).
Example for Classical Baithak: the tabla pair (dayan on the right, baya on the left) at waist height, the tanpura standing at the side.

- Each drum has hit zones (e.g. the dayan's rim for "Na" and centre for "Tin"; the baya for "Ge" and "Ke").
- A strike is a fast downward wrist movement that ends inside a zone.
  An open hand plays the resonant stroke, a closed hand the damped stroke.
- Hit instruments react: the membrane ripples, the drum bounces slightly, the zone glows, and the bol name pops above it.
- Melodic instruments (sitar, shehnai) are not struck; they light up and animate (strings vibrating, shehnai glowing) while their layer plays.

### Gestures (v1 vocabulary)

| Gesture | Effect |
|---|---|
| Person appears | Drone (tanpura) starts; instruments fade in |
| Strike into a drum zone | That drum's stroke (quantized in Jam; judged in Play-along) |
| Head nod in time | Locks a steady theka (background pattern) under your strikes; stop nodding and it fades back |
| Both hands raised high | Intensity up: denser patterns and the melody layer join (Jam) |
| Hands spread wide | Full ensemble on (Jam) |
| Pinch held | Arms a tihai (rhythmic cadence) that lands exactly on the next Sam with a visual burst (Jam) |
| Head tilt left/right | Switch the melody instrument (Jam) |
| Both fists, held 1 s | Stop / pause |
| Person leaves for 2 s | Fades to drone only |

Features are smoothed (one-euro filter) with hysteresis so states do not flicker.
Thresholds live in one config file so they can be tuned by feel.

### Jam mode (always sounds good)

- Every strike is quantized to the next 16th of the tala grid and plays the stroke of the zone that was hit (rim, centre, syahi), so the player chooses the stroke.
- A background theka keeps time once the person nods or plays a few hits; it follows intensity.
- Melodic layers are loop phrases in the template's key that start on Sam, so nothing can be out of key.

### Play-along mode (feedback)

- The player picks a chart: a traditional theka or tihai, or a short original composition, per template. Three charts per template at different difficulties.
- Cues approach each on-screen drum (a shrinking ring that closes on the zone at the moment to hit), with the bol name on it.
- Each hit is judged against the chart time after latency correction: Perfect, Good or Miss, with windows tuned for 30 fps tracking (starting values: Perfect +/- 70 ms, Good +/- 140 ms).
- The music plays the chart's correct backing throughout, and the player's own strokes play on top, so a weak run still sounds acceptable.
- Live streak and accuracy are on screen; the end shows a result card (accuracy %, best streak, grade).
- **Calibration**: a 5-second "hit on the beat" step the first time, which measures the person's average camera and reaction offset and stores it locally.

### Music engine

- Clock: `AudioContext.currentTime` with a 25 ms timer and 100 ms lookahead scheduling window.
- Tala: a cycle of N beats subdivided into 4 (16ths). Teentaal (16), Keherwa (8) and Dadra (6), with Sam and Khali marked.
- Patterns per template per intensity level; level changes take effect at the next vibhag (section) boundary.
- Bols map to strokes on the two drums (e.g. Dha = Na on dayan + Ge on baya).
- Mixer: per-layer gain, a light convolution reverb per template, a master limiter so loud playing never clips.
- Each scheduled note emits a note event (time, instrument, bol, velocity) for the visuals.

### Instruments (sound)

- Every voice sits behind one interface, so a voice can be generated in code or played from samples without other changes.
- First try generated voices: tabla dayan (inharmonic partials), baya (low tone with pitch glide), dhol, tanpura (plucked strings with buzz), shehnai and sitar.
- Early check (in the first build layer): compare each generated voice against a CC0 sample. Any instrument that sounds cheap switches to licensed samples.
  Sources and licenses go in `public/samples/LICENSES.md`.

### Templates

A template is one data file plus SVG art (backdrop and instruments):

```ts
{
  id: "baithak",
  name: "Classical Baithak",
  backdrop: "baithak.svg",
  instruments: [{ id: "dayan", art: "dayan.svg", anchor: "rightHip", zones: [...] }, ...],
  palette: {...},
  tala: "teentaal", bpm: 90, key: "C#",
  layers: { rhythm: "tabla", drone: "tanpura", melody: "sitar" },
  patterns: {...},
  charts: [...],                 // Play-along
  effects: "ink-ripple"
}
```

Templates in order of build:

1. **Classical Baithak** - tabla + tanpura + sitar, teentaal, 90 bpm, warm lamps and carpet, ink ripples. Built first: the tabla is the core idea.
2. **Baraat** - wedding procession: dhol + shehnai, keherwa, 120 bpm, marigold garlands and string lights, petal bursts.
3. **Bollywood Stage** - dhol + tabla over a modern kick/clap layer, keherwa, 100 bpm, stage lights and confetti.
4. **Garba Night** - dhol + harmonium-style pad, dadra, 130 bpm, mirror-work pattern, spinning circles.

### Visuals

All drawn into one canvas each frame, so the recording is exactly what the user sees:

- Mirrored camera feed framed inside the template's stage.
- Backdrop SVG rasterized once at load.
- On-screen instruments with hit reactions (above).
- **Tala ring**: beat dots, Sam marked X, Khali marked O, a sweeping playhead, beats lighting up.
- Skeleton glow: subtle lines on arms and a halo on the head that pulse with the beat.
- Hand trails following the wrists, colored by intensity.
- Play-along cues, judgment text (Perfect/Good/Miss), streak counter.
- **Watermark** with the app name and URL, always on in recordings (the growth loop).

Dynamic elements use Canvas 2D with Path2D built from SVG path strings: authored as SVG, rendered fast.

Stretch: **Beat poster export** - a generated SVG/PNG "rhythm mandala" from the notes played, as a second shareable artifact.

### Recording

- Output canvas is 1080x1920 (9:16) in record mode; the live view uses the same aspect ratio letterboxed on desktop.
- `canvas.captureStream(30)` plus the master audio bus via a `MediaStreamAudioDestinationNode`, into one MediaRecorder.
- MP4 (H.264 + AAC) where supported, otherwise WebM. Clips capped at 30 s in Jam; Play-along records the whole chart and ends on the result card.
- After recording: preview, then Share (Web Share API on mobile) or Download, with suggested post text including the app link.

### Privacy

The camera feed never leaves the device.
A recording is uploaded only when the user submits that clip to the shared gallery (Vercel Blob) from the preview sheet; the Submit button stays disabled until they tick a consent box saying the video, face and audio will be public.
The start screen says: "Your camera stays on your device. Nothing is uploaded unless you choose to submit a reel."
Bundled samples are MIT, CC0, CC-BY 3.0 or CC-BY 4.0, listed in public/samples/LICENSES.md; CC-BY sources are credited in the app's credits.

### Performance targets

- Render and tracking at 30 fps or better on a 2020-era laptop and a recent mid-range phone.
- Tracking, rendering and audio run on separate loops, so a slow frame never delays a note.
- Below 20 fps: drop to pose-only tracking and a lower detection resolution automatically.

### Build order (demo soon)

1. Camera + pose/hand tracking + Classical Baithak backdrop and tabla drawn on screen.
2. Strikes play tabla (Jam, quantized), with hit reactions and the tala ring. Sound quality check: generated vs CC0 samples.
3. Recording to 9:16 clip with share/download and watermark. **This is the minimum demo.**
4. Theka via head nod, intensity, melody layer, tihai.
5. Play-along: calibration, one chart, judging, result card in the recording.
6. Baraat template.
7. Remaining templates, more charts, beat poster, offline support.

Cut list if time runs out, from the end: 7, then 6, then parts of 4.

### Testing

- Unit: scheduler timing, tala math, quantization, Play-along judging with latency offsets, gesture classifiers on recorded landmark fixtures.
- End-to-end (Playwright, fake camera with a recorded video): app starts, person detected, strikes produce notes, a clip records and is a non-empty playable file.
- Manual feel check on desktop and on a propped phone for each template before calling it done.

## Left to the builder

- Exact sound parameters, patterns, chart contents, gesture thresholds and timing windows, tuned by ear and feel.
- SVG art for backdrops and instruments.
- File naming and internal APIs within the module layout.
- Hosting setup.

## My calls (check these)

- Working name AirTaal.
- Classical Baithak (tabla) built first, Baraat second.
- Vite + TypeScript without a UI framework; raw Web Audio instead of Tone.js.
- Head nod locks the theka, head tilt switches the melody instrument.
- Play-along timing windows +/- 70 ms (Perfect) and +/- 140 ms (Good) as starting values.
- No copyrighted songs; traditional thekas and original compositions only.

## v2 (out of scope here, shaped for)

Local peer-to-peer jam rooms: WebRTC data channels, QR-code join through a tiny local signaling server, a shared clock via ping round-trips, each peer sending intent events and owning one instrument, all peers rendering the same tala ring.
