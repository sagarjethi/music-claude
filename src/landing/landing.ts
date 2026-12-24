import "./landing.css";
import { REPO_URL } from "../brand";
import { paintBackdrop } from "../demo/backdrop";
import { stageSpec } from "../demo/stageSpec";
import { mountHeroDrums } from "./heroDrums";

interface Reel {
  id: string;
  videoUrl: string;
  title: string;
  mode: "jam" | "playalong";
  template: string;
  grade?: string;
  accuracy?: number;
  createdAt: string;
}

const REEL_COUNT = 6;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Teentaal as a ring: 16 matras, Sam at the top, Tali on 5 and 13, Khali on 9. */
function talaRing(): string {
  const dots: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const x = (Math.cos(a) * 78).toFixed(2);
    const y = (Math.sin(a) * 78).toFixed(2);
    if (i === 0) dots.push(`<circle cx="${x}" cy="${y}" r="8" fill="#FFE08A" stroke="#140B2E" stroke-width="2"/>`);
    else if (i === 8) dots.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="#140B2E" stroke="#F2B544" stroke-width="2"/>`);
    else if (i % 4 === 0) dots.push(`<circle cx="${x}" cy="${y}" r="5" fill="#F2B544" stroke="#140B2E" stroke-width="1.5"/>`);
    else dots.push(`<circle cx="${x}" cy="${y}" r="2.6" fill="#FFF3D6"/>`);
  }
  return `
    <svg class="tala" viewBox="-100 -100 200 200" aria-hidden="true" focusable="false">
      <circle r="78" fill="rgba(11,6,24,.5)" stroke="#F2B544" stroke-width="1.5"/>
      <circle r="62" fill="none" stroke="#F2B544" stroke-width=".6" stroke-dasharray="1 5" opacity=".7"/>
      ${dots.join("")}
      <g class="tala-hand"><circle cy="-78" r="12" fill="none" stroke="#FFE08A" stroke-width="2.5"/></g>
      <text y="-4" text-anchor="middle" class="tala-name">तीनताल</text>
      <text y="20" text-anchor="middle" class="tala-count">16 beats</text>
    </svg>`;
}

function fireflies(count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    // Deterministic scatter so the scene is the same on every load.
    const x = (i * 61.8) % 100;
    const y = 8 + ((i * 37.3) % 62);
    const delay = -((i * 1.7) % 9);
    const dur = 7 + ((i * 2.3) % 6);
    out += `<i class="fly" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;animation-delay:${delay.toFixed(1)}s;animation-duration:${dur.toFixed(1)}s"></i>`;
  }
  return out;
}

const MANJIRA_SVG = `
  <svg class="inst-art inst-art-manjira" viewBox="0 0 300 200" role="img" aria-label="Manjira, a pair of small brass hand cymbals joined by a cord">
    <defs>
      <radialGradient id="mj-brass" cx=".38" cy=".32" r=".8">
        <stop offset="0" stop-color="#FFE08A"/><stop offset=".55" stop-color="#E2A32A"/><stop offset="1" stop-color="#8A5A00"/>
      </radialGradient>
    </defs>
    <path d="M92 96C110 20 190 20 208 96" fill="none" stroke="#C2185B" stroke-width="5" stroke-linecap="round"/>
    <g stroke="#140B2E" stroke-width="3">
      <ellipse cx="92" cy="124" rx="66" ry="40" fill="url(#mj-brass)"/>
      <ellipse cx="92" cy="116" rx="26" ry="15" fill="url(#mj-brass)"/>
      <ellipse cx="208" cy="124" rx="66" ry="40" fill="url(#mj-brass)"/>
      <ellipse cx="208" cy="116" rx="26" ry="15" fill="url(#mj-brass)"/>
    </g>
    <g fill="none" stroke="#8A5A00" stroke-width="1.5" opacity=".7">
      <ellipse cx="92" cy="124" rx="52" ry="31"/><ellipse cx="208" cy="124" rx="52" ry="31"/>
    </g>
    <circle cx="92" cy="110" r="4" fill="#140B2E"/><circle cx="208" cy="110" r="4" fill="#140B2E"/>
  </svg>`;

const PAGE = `
<a class="skip" href="#main">Skip to content</a>
<header class="nav">
  <a class="brand" href="/" aria-label="AirTaal home"><span class="brand-name">AirTaal</span><span class="brand-deva" lang="hi" aria-hidden="true">ताल</span></a>
  <nav aria-label="Primary">
    <a class="nav-link" href="/gallery">Gallery</a>
    <a class="nav-link nav-wide" href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>
    <a class="btn btn-small" href="/play">Play now</a>
  </nav>
</header>

<main id="main">
  <section class="hero" aria-labelledby="hero-title">
    <div class="sky" aria-hidden="true">${fireflies(18)}</div>
    <div class="hero-inner">
      <div class="hero-copy">
        <h1 id="hero-title">Play the tabla<br>in thin air.</h1>
        <p class="pitch">Stand in front of your webcam, strike drums that are not there, and hear real tabla, dhol and manjira while you stand inside a Pichwai lotus pond.</p>
        <div class="cta">
          <a class="btn" href="/play">Play now</a>
          <a class="btn btn-ghost" href="/gallery">See the gallery</a>
        </div>
        <p class="fine">Free, in your browser, nothing to install. No camera? Touch, a mouse or your keyboard works too.</p>
      </div>

      <figure class="painting">
        <div class="canvas">
          <img class="backdrop" src="/art/backdrop-baithak.svg" width="1080" height="1920" alt="A Pichwai-style painting of a lotus pond at night, with a lotus garland across a starry sky." decoding="async">
          ${talaRing()}
          <i class="lotus lotus-a" aria-hidden="true"></i>
          <i class="lotus lotus-b" aria-hidden="true"></i>
          <i class="lotus lotus-c" aria-hidden="true"></i>
          <div class="drums">
            <img src="/art/tabla-pair.svg" width="900" height="500" alt="" decoding="async">
            <i class="cue"></i>
            <i class="ripple"></i>
            <span class="bol" lang="hi" aria-hidden="true">धा</span>
            <button type="button" class="drum drum-baya" data-drum="baya" aria-label="Play the baya, the bass drum"></button>
            <button type="button" class="drum drum-dayan" data-drum="dayan" aria-label="Play the dayan, the treble drum"></button>
          </div>
        </div>
        <figcaption>Go on, tap a drum. These are the real sounds.</figcaption>
      </figure>
    </div>
  </section>

  <section class="band steps" aria-labelledby="steps-title">
    <div class="wrap">
      <h2 id="steps-title">How it works</h2>
      <ol class="step-list">
        <li>
          <span class="num" lang="hi" aria-hidden="true">१</span>
          <h3>Stand back</h3>
          <p>Allow the camera and step back until it sees you from head to hips. You are cut out of the room and placed in the painting.</p>
        </li>
        <li>
          <span class="num" lang="hi" aria-hidden="true">२</span>
          <h3>Flick onto the drum skins</h3>
          <p>The drums sit at your hips. Flick a hand down onto a skin to strike it. Your first hit sets Sam and the tala ring starts counting.</p>
        </li>
        <li>
          <span class="num" lang="hi" aria-hidden="true">३</span>
          <h3>Record your reel</h3>
          <p>Record up to 30 seconds, full screen or as a tall 9:16 reel. Watch it back, then download or share it. Adding it to the public gallery is your choice, every time.</p>
        </li>
      </ol>
    </div>
  </section>

  <section class="band instruments" aria-labelledby="inst-title">
    <div class="wrap">
      <h2 id="inst-title">The instruments</h2>
      <p class="lede">Every sound is a recording of the real instrument, not a synth.</p>
      <div class="inst-groups">
        <div class="inst-group">
          <h3 class="group-title">You play</h3>
          <ul class="inst-list inst-list-3">
            <li>
              <div class="inst-stage"><img class="inst-art" src="/art/tabla-pair.svg" width="900" height="500" loading="lazy" decoding="async" alt="A tabla pair: the wide baya on the left and the narrower dayan on the right."></div>
              <h4>Tabla <span lang="hi">तबला</span></h4>
              <p>Six strokes across two drums: na, tin, tun and te on the right, ge and ke on the left.</p>
            </li>
            <li>
              <div class="inst-stage"><img class="inst-art" src="/art/dhol.svg" width="820" height="540" loading="lazy" decoding="async" alt="A dhol, a barrel drum with rope lacing, tassels and a head at each end."></div>
              <h4>Dhol <span lang="hi">ढोल</span></h4>
              <p>Bass on one head, treble on the other.</p>
            </li>
            <li>
              <div class="inst-stage">${MANJIRA_SVG}</div>
              <h4>Manjira <span lang="hi">मंजीरा</span></h4>
              <p>Finger cymbals. One bright ring.</p>
            </li>
          </ul>
        </div>
        <div class="inst-group">
          <h3 class="group-title">Plays with you, when you switch it on</h3>
          <ul class="inst-list inst-list-2">
            <li>
              <div class="inst-stage"><img class="inst-art inst-art-tanpura" src="/art/tanpura.svg" width="240" height="900" loading="lazy" decoding="async" alt="A tanpura, a long-necked four-string drone instrument."></div>
              <h4>Tanpura and theka</h4>
              <p>A steady drone, and a teentaal theka to keep you in time.</p>
            </li>
            <li>
              <div class="inst-stage"><img class="inst-art" src="/art/shehnai.svg" width="540" height="220" loading="lazy" decoding="async" alt="A shehnai, a wooden reed pipe with a flared brass bell."></div>
              <h4>Shehnai, sitar or piano</h4>
              <p>A melody in Raag Bhupali, in the voice you pick.</p>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </section>

  <section class="band playalong" aria-labelledby="pa-title">
    <div class="wrap pa-grid">
      <div>
        <h2 id="pa-title">Play-along</h2>
        <p class="lede">Gold rings close on the drum you should hit. Strike as the ring lands.</p>
        <ul class="judge" aria-label="How each hit is judged">
          <li class="judge-perfect"><strong>Perfect</strong> right on the beat</li>
          <li class="judge-good"><strong>Good</strong> a little early or late</li>
          <li class="judge-miss"><strong>Miss</strong> breaks your streak</li>
        </ul>
      </div>
      <div class="grades">
        <h3 class="group-title">Your grade, by accuracy</h3>
        <dl class="grade-row">
          <div class="grade grade-s"><dt>S</dt><dd>95% or more</dd></div>
          <div class="grade"><dt>A</dt><dd>85% or more</dd></div>
          <div class="grade"><dt>B</dt><dd>70% or more</dd></div>
          <div class="grade"><dt>C</dt><dd>under 70%</dd></div>
        </dl>
        <p class="fine">The result card shows your grade, accuracy and best streak. Record the run and the card is in the reel.</p>
      </div>
    </div>
  </section>

  <section class="band reels" aria-labelledby="reels-title">
    <div class="wrap">
      <div class="reels-head">
        <h2 id="reels-title">Latest reels</h2>
        <a class="text-link" href="/gallery">See the whole gallery</a>
      </div>
      <div id="reel-grid" class="reel-grid" aria-busy="true"></div>
      <div id="reel-status" class="reel-status" role="status" aria-live="polite" hidden></div>
    </div>
  </section>
</main>

<footer class="foot">
  <div class="wrap foot-inner">
    <p class="privacy"><strong>Your camera stays on your device.</strong> Tracking runs in the browser, and nothing is uploaded unless you choose to submit a reel to the gallery.</p>
    <nav aria-label="Footer">
      <a href="/play">Play</a>
      <a href="/gallery">Gallery</a>
      <a href="/credits.html">Sound credits</a>
      <a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>
    </nav>
  </div>
</footer>`;

function reelCard(reel: Reel): HTMLElement {
  const card = el("article", "reel");
  const video = el("video");
  // The #t fragment makes browsers paint the first frame as a preview, since reels have no poster.
  video.src = `${reel.videoUrl}#t=0.1`;
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.setAttribute("aria-label", reel.title);

  let badge = "Jam";
  if (reel.mode === "playalong") {
    badge = "Play-along";
    if (reel.grade) badge += ` ${reel.grade}`;
    if (typeof reel.accuracy === "number") badge += `, ${reel.accuracy}%`;
  }
  const meta = el("div", "reel-meta");
  meta.append(el("h3", "reel-title", reel.title), el("span", "reel-badge", badge));
  card.append(video, meta);
  return card;
}

function showStatus(status: HTMLElement, heading: string, body: string): void {
  const cta = el("a", "btn", "Play now");
  cta.href = "/play";
  status.replaceChildren(el("h3", undefined, heading), el("p", undefined, body), cta);
  status.hidden = false;
}

async function loadReels(root: HTMLElement): Promise<void> {
  const grid = root.querySelector<HTMLElement>("#reel-grid");
  const status = root.querySelector<HTMLElement>("#reel-status");
  if (!grid || !status) return;

  const skeletons: HTMLElement[] = [];
  for (let i = 0; i < REEL_COUNT; i++) {
    const s = el("div", "reel reel-skeleton");
    s.setAttribute("aria-hidden", "true");
    skeletons.push(s);
  }
  grid.replaceChildren(...skeletons);

  // Only one reel plays at a time.
  grid.addEventListener(
    "play",
    (e) => {
      for (const v of grid.querySelectorAll("video")) if (v !== e.target) v.pause();
    },
    true,
  );

  try {
    const res = await fetch("/api/recordings", { headers: { Accept: "application/json" } });
    if (res.status === 503) {
      grid.hidden = true;
      showStatus(status, "The gallery is not open yet", "Reels will show up here once gallery storage is connected. You can still play and download your own reel.");
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: unknown = await res.json();
    const list = Array.isArray(data) ? data : (data as { recordings?: unknown }).recordings;
    const reels = (Array.isArray(list) ? (list as Reel[]) : []).slice(0, REEL_COUNT);
    if (reels.length === 0) {
      grid.hidden = true;
      showStatus(status, "No reels yet", "Play a groove, record it, and submit it to be the first one here.");
      return;
    }
    grid.replaceChildren(...reels.map(reelCard));
  } catch {
    grid.hidden = true;
    showStatus(status, "Reels could not load", "Check your connection and refresh. Playing works without them.");
  } finally {
    grid.removeAttribute("aria-busy");
  }
}

/** On a wide screen the hero painting is landscape, laid out by the same code as the stage. */
async function widenPainting(root: HTMLElement): Promise<void> {
  const img = root.querySelector<HTMLImageElement>(".backdrop");
  const wide = matchMedia("(min-width: 1100px)");
  if (!img) return;
  const paint = async () => {
    const canvas = await paintBackdrop("/art/backdrop-baithak.svg", stageSpec(4, 3));
    canvas.toBlob((blob) => { if (blob) img.src = URL.createObjectURL(blob); }, "image/webp", 0.92);
  };
  // If it cannot be painted, the tall artwork stays, cropped by the frame.
  if (wide.matches) await paint().catch(() => undefined);
  else wide.addEventListener("change", () => void paint().catch(() => undefined), { once: true });
}

export function mountLanding(root: HTMLElement): void {
  document.documentElement.classList.add("landing");
  root.innerHTML = PAGE;
  mountHeroDrums(root);
  void widenPainting(root);
  void loadReels(root);
}
