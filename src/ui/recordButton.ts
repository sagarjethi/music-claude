import { fromMarkup, part } from "./dom";

export type RecordState =
  | { type: "idle" }
  /** `beat` is null while waiting for the beat the countdown starts on. */
  | { type: "countdown"; beat: 3 | 2 | 1 | null }
  | { type: "recording"; secondsLeft: number; of: number }
  | { type: "saving" }
  /** There is no button, only the reason. */
  | { type: "unsupported"; reason: string };

const DEVANAGARI = { 3: "३", 2: "२", 1: "१" } as const;
const LABELS = { idle: "Record", countdown: "Cancel recording", recording: "Stop recording", saving: "Saving", unsupported: "" };
const RING_LENGTH = 2 * Math.PI * 46;

const clockTime = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The record button with its countdown and timer. It lies over the canvas, so none of it is in the clip. */
export function createRecordButton(onPress: () => void): { el: HTMLElement; set(state: RecordState): void } {
  const el = fromMarkup(`
    <div class="at-record">
      <div class="at-count" hidden><span lang="hi" aria-hidden="true"></span><b></b></div>
      <div class="at-record__dock">
        <p class="at-record__time"><span role="timer" aria-label="Time recorded"></span></p>
        <p class="at-record__note" role="status"></p>
        <button type="button">
          <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/><circle class="at-record__arc" cx="50" cy="50" r="46"/></svg>
          <i></i>
        </button>
      </div>
    </div>`);
  const button = part<HTMLButtonElement>(el, "button");
  const count = part(el, ".at-count");
  const numeral = part(count, "span");
  const digit = part(count, "b");
  const time = part(el, ".at-record__time");
  const clock = part(time, "span");
  const note = part(el, ".at-record__note");
  const arc = part<SVGCircleElement>(el, ".at-record__arc");
  arc.style.strokeDasharray = String(RING_LENGTH);
  button.onclick = onPress;

  const set = (s: RecordState) => {
    el.dataset.state = s.type;
    button.hidden = s.type === "unsupported";
    button.disabled = s.type === "saving";
    button.setAttribute("aria-label", LABELS[s.type]);

    const beat = s.type === "countdown" ? s.beat : null;
    count.hidden = beat === null;
    if (beat !== null && digit.textContent !== String(beat)) {
      numeral.textContent = DEVANAGARI[beat];
      digit.textContent = String(beat);
      // Out and in again restarts the numeral's animation on every beat.
      count.replaceWith(count);
    }
    if (beat === null) digit.textContent = "";

    time.hidden = s.type !== "recording";
    if (s.type === "recording") {
      clock.textContent = `${clockTime(s.of - s.secondsLeft)} / ${clockTime(s.of)}`;
      // The arc runs a second ahead of the clock, and its one-second transition brings it there on time.
      const share = Math.min(1, (s.of - s.secondsLeft + 1) / s.of);
      arc.style.strokeDashoffset = String(RING_LENGTH * (1 - share));
    } else arc.style.strokeDashoffset = String(RING_LENGTH);

    const text = s.type === "unsupported" ? s.reason : s.type === "countdown" ? "Tap to cancel" : s.type === "saving" ? "Saving your clip" : "";
    if (note.textContent !== text) note.textContent = text;
  };
  set({ type: "idle" });
  return { el, set };
}
