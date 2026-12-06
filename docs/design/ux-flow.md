# AirTaal - UX flow, control dock and 3D effects layer

Companion to `docs/design/visual-design.md`.
This file covers three new modules and how they are wired into `src/demo/demo.ts`.
The integration in section 3 is done; the steps are kept as a record of what changed in `demo.ts`.

| File | What it is |
|---|---|
| `src/demo/ui.ts`, `src/demo/ui.css` | Start screen, control dock, toasts, record timer. Plain DOM. |
| `src/demo/fx3d.ts` | Three.js (WebGL2) effects layer on its own transparent 1080 x 1920 canvas. |
| `fxlab.html`, `src/demo/fxlab.ts` | Dev-only harness for both. Not a Vite build input. |

## 1. The flow, end to end

| Step | What the player sees | Target |
|---|---|---|
| Landing `/` | Landing page, one link to `/play`. | Unchanged. |
| Start screen `/play` | An arched panel over the dimmed lotus pond: wordmark, three numbered steps, one gold button. | Readable in 3 seconds, no scroll at 375 x 812. |
| Start | "Start with camera" unlocks audio and asks for the camera. The button reads "Opening the camera..." while loading. "No camera? Play with touch" skips the prompt. | One tap. |
| First sound | Stage appears, dock below it, and a coach toast: "Flick a fingertip down onto a drum skin" (camera) or "Tap a drum" (touch). | Under 5 seconds from the tap in touch mode. |
| Discover | The dock groups controls by what they do: Instrument, Backing, Modes, Record. Each toggle answers with a toast the first time. | No reading needed to try a control. |
| Record | The sindoor lamp becomes a stop square, a ring fills over 30 seconds, and the timer reads "0:12 / 0:30". | Recording state visible without looking at the stage. |
| Preview | `showRecordSheet` opens (unchanged): preview, download, share. | - |
| Submit | Title, consent tick, upload progress (unchanged). | - |
| Gallery | Link on the start screen and at the end of the record sheet. | - |

Suggested toasts, in the order a new player meets them:

| When | Call |
|---|---|
| Stage ready, camera | `ui.toast("Flick a fingertip down onto a drum skin", 0)` and clear it with `ui.toast("")` on the first hit |
| Stage ready, touch | `ui.toast("Tap a drum, the manjira or the shehnai", 0)` |
| After 8 hits with nothing else on | `ui.toast("Try Theka for a groove to play over")` |
| Tempo follow changes the tempo | `ui.toast("Following your tempo: 104 BPM")` |
| Loop armed | `ui.toast("Loop recording from Sam... 3 2 1", 0)`, then `ui.toast("Loop playing. Play over it")` |
| Play-along on | `ui.toast("Hit each ring as it closes")` |
| Recording stops | `ui.toast("Saved. Preview your reel")` |

## 2. What changed and why

### Start screen

- The panel is an arch, the same shape as the niche the player stands in, so the first screen already looks like the product.
- The pond backdrop sits behind it at low contrast, so the first second shows what the player is about to step into.
- Three numbered steps with pictograms replace one long sentence: stand back, flick down, record.
  They are numbered because they are a sequence.
- The flick pictogram is the only thing that moves: a fingertip comes down and the skin answers with a ring.
  It teaches the one gesture people get wrong.
- The camera explainer sits directly under the camera button, where the browser prompt is about to appear.
  It says what the camera is used for, that video stays on the device, and when anything is uploaded.
- Errors say what happened and what to do next, and every one offers touch play as the way out.
  The old screen showed raw error text.
- The Start button shows progress text and both buttons are disabled while loading, so a slow model download does not look like a dead button.
- Links to Home, Gallery and Sound credits are at the foot of the panel.

### Control dock

- Ten loose pills that wrapped unpredictably became four groups: Instrument (Tabla, Dhol), Backing (Tanpura, Theka, Melody, Accompany), Modes (Play-along, Loop, Follow), Record.
- Follow and Accompany start on.
  Loop shows its state as its label: Loop, Armed, Rec, then "1 layer", "2 layers"; pressing it while active clears the loop.
- Tabla and Dhol share one frame and behave as a radio pair, because they are one choice.
- Every control has an icon and a label.
  On is a lit lamp: filled gold on indigo, the same language as the diyas on the stage.
- Buttons are small arches, and the dock's top edge is a scalloped toran like the garland across the backdrop.
- Melody shows its current instrument as its label ("Sitar") instead of "Melody: Sitar", which did not fit a phone.
- Record is a sindoor lamp in a gold ring, set apart at the end of the dock.
  While recording the ring fills over 30 seconds and a timer appears.
  On a wide screen the timer floats above the lamp so the dock does not shift.
- The dock is in normal flow under the canvas, so it never covers the stage.
  At 375 px it is two rows, 132 px tall: Instrument and Record on top, seven toggles below.
  Accompany reads "Answer" on a phone so the row fits.
- Tooltips name the control, say what it does and show its key.
- Keyboard: T tabla, D dhol, 1 tanpura, 2 theka, 3 melody, 4 accompany, 5 play-along, 6 loop, 7 follow, Space record.
  Keys are ignored while typing, while the start screen is open and while the record sheet is open.
- Toasts appear just above the dock, over the pond at the foot of the stage, which the layout spec already allows to be covered.
  They are DOM, so they are never in a recording.

### 3D effects layer

Everything is tied to a musical event, as the visual spec requires.

| Event | Effect |
|---|---|
| Dayan hit | Two tight, quick shockwave rings on the skin, lotus petals, sparks. Rays and sparks from the striking hand. |
| Baya hit | One slow heavy swell, marigolds lifted off the skin. A low, wide ring leaves the player's waist. |
| Dhol hit | Double rings, a marigold burst, a short camera kick. Waist ring. |
| Manjira | A four-point glint and slow twinkling sparks. A brief bead-and-ray crown above the player's head. |
| Melody phrase | Gold motes that rise and curl. While the melody bus is sounding, silk ribbons stream from both hands. |
| Every beat | Diyas flare, fireflies brighten, the arch band of the rangoli pulses. |
| Sam | A gold rangoli fan opens around the niche (16 lotus petals, one per matra, then 32), a ring of light leaves the tala ring, and flowers fall down both sides of the niche. |
| Tali (beats 5 and 13) | The first petal ring answers at 40 percent. |
| Khali (beat 9) | The scene dims 20 percent and recovers over a beat and a half. |
| Perfect, Good, Miss | Gold glint with 44 sparks, a pale blue ring with 14 sparks, a violet smoke puff. |
| Drone level | A gold aura rises off the player like heat off a diya and breathes with the tanpura. |
| Energy | Moon shafts, firefly count, diya flame height and glow strength. |

Depth comes from a perspective camera with a slow sway.
Fireflies are spread through 3400 units of depth with depth-of-field bokeh, petals fly toward and away from the camera, and the Sam flowers fall at different distances.
The plane z = 0 maps one to one onto stage pixels, and the camera always looks at its centre, so rings and glows stay registered with the 2D drums.

The player's face is protected.
The aura, waist rings and ribbons are masked by a head-and-torso shape built from the player's box and are dimmed to 6 percent over the top 30 percent of the box.
The crown is drawn only outside the head.
A hand held in front of the face gets no rays.
The Sam flowers fall beside the niche, not through it.

Quality "low" halves every pool and skips the glow pass.
Reduced motion turns off the camera sway and kick, the flower shower, the Sam light ring and the Khali dim, and cuts burst sizes to 30 percent.

Measured on this machine (Apple silicon laptop, 1080 x 1920, worst case with a dhol, dayan and manjira hit every 8 frames plus Sam and a Perfect every 30): render plus a forced GPU sync has a median of 4.3 ms and a 95th percentile of 7.7 ms at "high", and a median of 3.4 ms at "low".
The glow pass is 9 small full-screen passes at quarter and eighth resolution.
There are 10 draw calls in the scene.

## 3. Integration steps for the lead

### ui.ts

1. In `mountDemo`, delete the `<style>` block, the `#start` div and the button row from `root.innerHTML`.
   Keep the flex column wrapper and the canvas.
2. Create the UI and mount it into that wrapper, after the canvas:
   ```ts
   const ui = createUi(wrapper, {
     start: (mode) => run(root, canvas, mode === "camera", ui),
     setInstrument: (i) => { mode = i; },
     toggle: (name) => toggles[name](),      // returns the new state
     cycleMelody: () => nextMelodyName(),    // "Shehnai" | "Sitar" | "Piano" | "Off"
     record: () => toggleRecording(),
   });
   ui.mountDock();
   ui.showStart();
   ```
   `start` is called before `run` has created its closures, so either pass `ui` into `run` and let `run` register the handlers on a small mutable object, or mount the dock at the top of `run`.
3. Delete `begin`, the `#go` and `#touch` handlers and the `#err` writes.
   `handlers.start` rejecting is enough: the start screen shows the message and re-enables its buttons.
   The screen closes itself when `start` resolves.
4. Replace every `setAttribute("aria-pressed", ...)` with `ui.setPressed(name, on)`.
   This covers Play-along forcing Tabla and Theka on (`ui.setPressed("tabla", true)`, `ui.setPressed("theka", true)`) and `finishChart` (`ui.setPressed("playalong", false)`).
5. Replace `recBtn.textContent` writes with `ui.setRecording(true, seconds)` once a second while recording and `ui.setRecording(false)` in `onstop`.
   Replace the `MediaRecorder` check with `ui.setEnabled("record", false, "Recording is not supported in this browser")`.
6. Remove the "REC 0:12" text drawn on the canvas (step 13 of the frame).
   The visual spec says nothing about recording is drawn into the reel.
7. Replace the on-canvas hint (the `handsVisible === 0` text at y 1040) with the coach toasts in section 1.
8. `showRecordSheet` uses the old `.at-btn` class.
   Either keep that one CSS rule or restyle the sheet later.

### fx3d.ts

1. Create it once in `run`, after the art has loaded:
   ```ts
   const fx = createFx3D({ quality: "high" });   // null when WebGL2 is missing: skip every fx call
   ```
   `createFx3D` compiles its shaders at creation, which can take up to a second, so call it during loading, not on the first hit.
2. In `strike`, after the sound is scheduled:
   - drum zones: `fx?.hit(x, y, color, v, mode === "dhol" ? "dhol" : z.id.startsWith("zone-baya") ? "baya" : "dayan")`
   - manjira: `fx?.hit(MANJIRA.x, MANJIRA.y, CREAM, vel, "manjira")`
   - shehnai box: `fx?.hit(sb.x + sb.w * 0.6, sb.y + sb.h / 2, GOLD, 0.7, "melody")`
   Then remove the 2D `burst(...)` calls and the 2D `petals` loop (frame step 10).
   The 2D membrane ripples can stay or go; the fx rings cover them.
3. Beats: where `samFlash` is set in the 50 ms scheduler, schedule `fx?.beat(beat, beat === 0)` with the same `setTimeout` delay, for every beat and not only Sam.
   Remove the Sam petal spawn (`if (samK > 0.97 ...)`).
4. In `judge(j)`: `fx?.judge(x, y, j)` at the struck zone's label anchor, about 60 px above it.
5. Each frame, before drawing:
   ```ts
   fx?.setEnergy(energy);             // hits in the last 2 s divided by 12, clamped to 1
   fx?.setPerson(personBox, fingertips);
   fx?.setLevels(levels);             // AnalyserNode peak per bus, 0..1
   fx?.render(now);
   ```
   `personBox` is the stage-px bounds of the cut-out; a zero-size box means nobody is in frame.
   A cheap source is the bounding box of mask pixels above 0.5, sampled every fourth row and column, mapped through `cam`, then clamped to the niche.
6. Frame order: draw `fx.canvas` after step 8 (the main drum) and before step 9 (hand trails):
   ```ts
   if (fx) g.drawImage(fx.canvas, 0, 0);
   ```
   Hand trails, bol pops, the result card and the tala ring stay on top.
7. Remove the 2D fireflies (frame step 4); the fx layer has its own with depth.
8. If `NICHE` or the tala ring centre move, pass them: `createFx3D({ niche: NICHE, talaRing: { x: 540, y: 250, r: 206 } })`.

## 4. Decisions, and how the lead ruled

Rulings: keep the box mask; levels come from the player bus, the player baya exciter, the drone bus and the melody bus; fx3d loads with a dynamic import; `.at-btn` stays for the record sheet.
In `demo.ts` the player bus level is credited to the drum the player struck last, so dayan, baya and manjira are told apart without separate buses.
The effects layer is used for the player's own strokes only; backing strokes keep their soft 2D zone glow and ripple.

The open points as first written:

- **Truly behind the player.** The fx layer is one canvas drawn over the cut-out, so "behind" is a mask built from the box.
  It reads well, but an arm stretched far outside the torso shape will have the aura and waist rings drawn across it.
  The exact fix is a second composite: render the player effects alone and draw them before the cut-out.
  That costs one more WebGL render per frame (an estimated 2 ms, not measured) and a small API addition.
- **Levels from backing parts.** `setLevels` reacts to any sharp rise, so a backing theka on the same bus as the player will also throw waist rings and hand sparks.
  Pass the player bus only if the effects should mean "you did this".
- **Bundle size.** `fx3d.ts` pulls in Three.js core.
  Load it with a dynamic `import()` inside `run` so the start screen is not waiting on it.
- **Quality switch.** The module does not step quality down by itself.
  Start at "high", and if the frame time averages over 30 ms for two seconds, dispose and recreate at "low" between recordings.
- **Theka button and tempo.** The dock has room for a tempo readout next to Follow if you want one later; today the tempo is only on the tala ring.
