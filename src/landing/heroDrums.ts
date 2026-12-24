/** The landing page's tabla, playable: a tap on either drum plays its real sample and shows the bol. */
const STROKES = {
  baya: { url: "/samples/tabla/ge.mp3", bol: "गे", x: 27.1 },
  dayan: { url: "/samples/tabla/na.mp3", bol: "ना", x: 78.4 },
} as const;
type Drum = keyof typeof STROKES;

export function mountHeroDrums(root: HTMLElement): void {
  const drums = root.querySelector<HTMLElement>(".drums");
  if (!drums) return;
  let ctx: AudioContext | null = null;
  const buffers = new Map<Drum, Promise<AudioBuffer>>();
  /** Browsers only allow sound after a gesture, so the audio starts with the first tap. */
  const load = (c: AudioContext, d: Drum) => {
    let b = buffers.get(d);
    if (!b) {
      b = fetch(STROKES[d].url).then((r) => r.arrayBuffer()).then((a) => c.decodeAudioData(a));
      b.catch(() => buffers.delete(d));
      buffers.set(d, b);
    }
    return b;
  };
  const show = (d: Drum) => {
    drums.classList.add("played");
    const hit = document.createElement("span");
    hit.className = "hit";
    hit.lang = "hi";
    hit.setAttribute("aria-hidden", "true");
    hit.style.left = `${STROKES[d].x}%`;
    hit.textContent = STROKES[d].bol;
    hit.addEventListener("animationend", () => hit.remove());
    drums.append(hit);
  };
  const play = async (d: Drum) => {
    show(d);
    ctx ??= new AudioContext();
    void ctx.resume();
    for (const other of Object.keys(STROKES) as Drum[]) void load(ctx, other).catch(() => undefined);
    try {
      const src = new AudioBufferSourceNode(ctx, { buffer: await load(ctx, d) });
      src.connect(ctx.destination);
      src.start();
    } catch {
      // No sound (offline or blocked): the drum still answers on screen.
    }
  };
  for (const b of drums.querySelectorAll<HTMLButtonElement>("button[data-drum]")) {
    const d = b.dataset.drum as Drum;
    b.addEventListener("pointerdown", () => void play(d));
    // Keyboard and assistive-tech presses arrive as clicks with no pointer behind them.
    b.addEventListener("click", (e) => { if (e.detail === 0) void play(d); });
  }
}
