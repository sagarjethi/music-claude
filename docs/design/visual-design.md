# AirTaal - Visual Design

Companion to `docs/superpowers/specs/2026-12-06-gesture-orchestra-design.md`.
Motion mockups: `docs/design/mockups.html`.
Art assets: `docs/design/svg/`.

## 1. Art direction

### The idea

The player steps inside a living Indian painting, and the painting is the instrument's display.
Every template reimagines one specific painting or textile tradition, and the motifs of that tradition are the things that move in time with the music.
Lotuses bloom on Sam.
Fish swim around the tala ring.
A peacock fan opens behind the player when the full ensemble comes in.
Mirrors flash on every hit and a kolam draws itself on the floor as the streak grows.

Nothing on screen is decoration only.
Each moving element is bound to a musical event, so a viewer with the sound off can still see the rhythm.

### Why it reads in a 9:16 feed thumbnail

- One silhouette per template: a lotus pond at night, a peacock fan on paper, a mirror chakra on dyed cloth.
  Each is recognisable at 108 px wide, and the three look nothing like each other, so a second clip in the same feed still looks new.
- The player is always the centre, ringed by a gold, hatched or stitched outline, so the eye lands on a person first.
- The tala ring sits where a moon would hang, top centre, and is the only circular object in the top band.
- Large Devanagari bol glyphs pop on every stroke.
  Big moving letters are the strongest scroll-stopper in a muted autoplay feed.
- One dark template, one light template and one saturated template, so the product has range in a grid of posts.

### Respect

- Pichwai is temple art made for Shrinathji at Nathdwara.
  We borrow the Kamal Talai (lotus pond) setting and the Sharad Purnima night only.
  No deity, no cows carrying sacred markings, and the head halo is a plain rhythm ring rather than a nimbus.
- Madhubani kohbar painting belongs to the wedding chamber and is traditionally women's work.
  We use its public vocabulary (fish, peacock, lotus, borders, line-fill) and credit the tradition by name in the template picker.
- Kutch embroidery styles belong to named communities (Rabari, Ahir, Meghwal and others).
  We use the general abhla and bandhani vocabulary and do not copy a specific community's signature layout.
- Kolam is a Tamil threshold tradition and Gujarat's own floor art is rangoli or sathiya.
  The Garba floor pattern is described as a rangoli drawn with the kolam technique of looping a line around dots.

### Sources

These informed the motif choices.
Several are retailer or encyclopedia pages, so symbolism claims are treated as secondary and only visual vocabulary is relied on.

- Pichwai materials and palette: Smithsonian National Museum of Asian Art, "Identifying the pichwai painter's palette", https://asia.si.edu/whats-on/blog/posts/identifying-the-pichwai-painters-palette
- Pichwai, Sharad Purnima night scene: Smithsonian, "Pichwai Portals", https://asia.si.edu/interactives/pichwai-portals/pichwai-1.html
- Pichwai motifs (lotus, Kamal Talai, cows): MeMeraki, "Motifs in Pichwai Art", https://www.memeraki.com/blogs/posts/motifs-in-pichwai-art
- Kamal Talai composition: Gaatha, https://shop.gaatha.com/pichwai-painting-kamal-talai
- Kohbar symbols (lotus pond, fish, tortoise): Google Arts and Culture, "Kohbar", https://artsandculture.google.com/asset/kohbar/hgF_drG0XZan7g
- Mithila painting practice: QAGOMA, "Pushpa Kumari's Mithila paintings", https://collection.qagoma.qld.gov.au/stories/15854
- Madhubani motif vocabulary, kachni and bharni: MeMeraki, https://www.memeraki.com/blogs/posts/understanding-the-symbolism-of-motifs-in-madhubani-art
- Kutch embroidery and abhla: Wikipedia, https://en.wikipedia.org/wiki/Kutch_embroidery and Incredible India, https://incredibleindia.gov.in/en/gujarat/dwarka/kutch-embroidery
- Kutch communities and crafts: Google Arts and Culture, "Meghwals and Ahirs of Kutch", https://artsandculture.google.com/story/_wVxCRkTbDtcJw
- Bandhani: Incredible India, "Crafts of Kutch", https://incredibleindia.gov.in/en/gujarat/kutch/crafts-of-kutch
- Truck art motifs and lettering: Wikipedia, "Truck art in South Asia", https://en.wikipedia.org/wiki/Truck_art_in_South_Asia
- Warli geometry and the tarpa circle: Wikipedia, https://www.wikipedia.org/wiki/Warli_painting
- Tribal painting overview (Warli, Gond): CCRT, "Living Traditions: Tribal Painting", https://ccrtindia.gov.in/wp-content/uploads/2021/05/Living-of-Tradition-Tribal-Painting.pdf
- Rangoli and kolam: Britannica, https://www.britannica.com/art/rangoli

No source was found in this pass for hand-painted Bollywood poster lettering.
The Bollywood Stage direction below rests on general knowledge and should be checked against reference posters before that template is built.

## 2. Renderer

The app renders with Three.js on WebGL2, with pmndrs `postprocessing` for selective bloom, `SVGLoader` for the art, a `VideoTexture` for the camera, GPU-instanced particles, and `troika-three-text` for SDF text in Latin and Devanagari.
This replaces the Canvas 2D plan in the product spec.
The reason is concrete: bloom, the player cut-out with art-style outlines, water displacement and thousands of instanced petals are either impossible or too slow in Canvas 2D.

One orthographic scene at 1080 x 1920 world units, so every number in this document is a world coordinate.
Depth is faked with z-ordered layers and a small parallax driven by the player's head position (maximum 24 units of shift on the nearest layer).

### Layer stack, back to front

| z | Layer | Built as | Notes |
|---|---|---|---|
| 0 | Ground | One full-screen quad with a per-template fragment shader | Sky and water, paper grain, or dyed cloth bands |
| 1 | Far art | Backdrop SVG groups rasterized once to textures at 1x | Parallax factor 0.15 |
| 2 | Generative art, back | Instanced meshes from SVG shapes | Lotuses, peacock fan, mirror chakra, bandhani dots |
| 3 | Player | Quad with `VideoTexture` and segmentation mask | Mirrored, graded, outlined in shader |
| 4 | Generative art, front | Instanced meshes | Near lotuses, floor kolam |
| 5 | Instruments | Lit meshes, see section 6 | Anchored to tracked hips and shoulders |
| 6 | Effects | Instanced particles, ripple rings, hand marks, cue rings | Additive, on the bloom layer |
| 7 | HUD | Troika text and the tala ring | Never bloomed, always legible |
| 8 | Border | Backdrop SVG border group as a texture | Static |

The canvas is the recording.
The record button, timer, share sheet and pickers are DOM elements over the canvas and never appear in a clip.

### The player cut-out

The camera frame is segmented with the MediaPipe pose landmarker's segmentation mask (`outputSegmentationMasks: true`), uploaded as a single-channel texture.
The player shader does four things.

1. Samples the mirrored video inside the mask with a 3-texel feathered edge.
2. Grades it toward the template: lift shadows to the template's ink colour and multiply by a warm or cool tint at 12 to 18 percent.
3. Builds an outline from a blurred copy of the mask (two 9-tap passes at quarter resolution), thresholded into bands.
4. Fills each band per template: solid gold lines for Pichwai, an ink line plus a hatched band for Madhubani, stitched colour bands for Garba.

At intensity level 3 and during a tihai the body itself takes a 30 percent overlay of the template's small repeat (leaf buti, line-fill circles, bandhani dot clusters), so the player becomes part of the painting for a moment.

Fallback when the mask costs too much or tracking drops to pose-only at low resolution: window mode.
The camera is shown un-segmented inside a cusped arch aperture cut into the backdrop, and all outlines are replaced by the skeleton glow.
Everything else in this document still applies.

## 3. Templates

Each palette lists hex values with WCAG contrast ratios for the HUD pairs that matter.
Because the player is cut out and the world is painted, HUD text sits on known colours, which is why the ratios can be stated at all.
Where text can cross the player or an instrument it always carries an ink outline (section 4), since ivory on a mid-grey camera image is only 2.9:1.

### 3.1 Classical Baithak - Pichwai lotus pond

Tradition: the Kamal Talai pichwais of Nathdwara, set on the Sharad Purnima full-moon night.
Tabla, tanpura, sitar, teentaal, 90 bpm.

| Role | Name | Hex |
|---|---|---|
| Ground | Night indigo | `#0B1040` (sky top `#05061C`, water `#101A5A`) |
| Ink | Kajal | `#140B2E` |
| Primary light | Gold leaf | `#F2B544` (highlight `#FFE08A`, deep `#B97A14`) |
| Text | Ivory | `#F7EBD3` |
| Motif | Lotus pink | `#C2185B` to `#F06292` to `#FFF1F3` |
| Motif | Leaf green | `#11684F` (light `#2FA07A`) |
| Accent | Sindoor | `#D2391E` |
| Border | Maroon | `#4A0E2E` |

Contrast: ivory on night indigo 15.3:1, gold on night indigo 9.9:1, gold highlight on the ring plaque 14.8:1.

What is alive:

- The pond holds 31 lotuses on three depth layers.
  On Sam a ring of light leaves the tala ring and every lotus it passes snaps open, then closes slowly over the rest of the cycle.
- On each Tali (matras 5 and 13) the lotuses open halfway and settle.
- On Khali (matra 9) the whole pond dims for one beat, the visual meaning of the empty beat.
- Every stroke sends two concentric ripples across the water from beneath the struck drum.
- Gold dust rises continuously and thickens with intensity.
- The tanpura drone is the slow drift of the water lines.
  When the drone stops the water is still.

### 3.2 Baraat - Madhubani kohbar

Tradition: Mithila wedding-chamber painting, with its fish, peacocks, lotus pond, singada triangle borders and double outlines filled with fine lines.
Dhol, shehnai, keherwa, 120 bpm.

| Role | Name | Hex |
|---|---|---|
| Ground | Hand-made paper | `#FBF0D2` (edge `#EBD7A6`) |
| Ink | Kajal | `#140B2E` |
| Primary | Sindoor red | `#D2391E` |
| Primary | Turmeric | `#FFC21A` |
| Motif | Parrot green | `#2BB673` (leaf `#1E7A46`) |
| Motif | Indigo blue | `#1565C0` |
| Motif | Rani pink | `#E91E79` |
| Motif | Marigold | `#F57C00` |

Contrast: ink on paper 16.6:1, sindoor on paper 4.3:1 so sindoor is used for display sizes of 26 px and up only.
This is the light template.
All HUD text is ink or sindoor with no outline, except bol pops, which are ivory with an ink outline because they cross the fan.

What is alive:

- The tala ring is eight fish chasing each other, one per matra.
  The Sam fish is red and gold, the Khali fish is an empty outline, and the fish on the current beat swells and turns turmeric.
- Hands spread wide brings in the full ensemble and opens a peacock fan of 35 feathers behind the player, hinged at the hips.
  A wave of swelling feather eyes travels from the centre of the fan to its tips every two beats.
- Marigold petals burst from both hands on every beat.
- The shehnai melody is three parallel wavy lines leaving the bell, the kachni line-fill turned into sound.
- The player's outline is the Madhubani double line with hatching between the two lines.

### 3.3 Bollywood Stage - hand-painted poster and truck art

Tradition: hand-painted cinema hoardings and the phool-patti lettering and panels of South Asian truck art.
Dhol and tabla over kick and clap, keherwa, 100 bpm.

| Role | Name | Hex |
|---|---|---|
| Ground | Poster red | `#C4161C` |
| Primary | Chrome yellow | `#FFD400` |
| Primary | Cyan enamel | `#00B8D4` |
| Motif | Hot pink | `#FF2D87` |
| Motif | Bottle green | `#0B6B3A` |
| Text | White | `#FFFFFF` |
| Ink | Black enamel | `#140B2E` |

Contrast: white on poster red 6.0:1, chrome yellow on poster red 4.2:1 so yellow type always has a black outline, ink on cyan 7.9:1.

What is alive:

- A sunburst of 24 alternating red and yellow rays turns behind the player and jumps one ray per beat.
- The bol of each stroke is painted as extruded poster lettering with a brush-stroke highlight, and stacks into a title line that wipes on Sam.
- Truck-art chain tassels hang from the top border and swing with a spring driven by stroke velocity.
- Two painted spotlights sweep and cross on Sam.
- The player's cut-out is posterized to four tones with a visible brush texture, like a painted film star.
- Confetti on tihai.

### 3.4 Garba Night - abhla, bandhani and rangoli

Tradition: Kutch mirror-work embroidery, bandhani tie-dye and floor rangoli drawn by looping a line around a grid of dots.
Dhol, harmonium pad, dadra, 130 bpm.

| Role | Name | Hex |
|---|---|---|
| Ground | Night | `#0B0714` |
| Cloth bands | Dyed maroon, rani, green, purple, brick | `#6A0B33`, `#A50E4B`, `#0C4A36`, `#3A0B4A`, `#8A1A12` |
| Primary | Turmeric | `#FFC21A` |
| Primary | Rani pink | `#E91E79` |
| Motif | Parrot green | `#2BB673` |
| Motif | Vermilion | `#D2391E` |
| Text and tied dots | White | `#FFFFFF` |
| Mirror | Glass | `#FFFFFF` to `#C9D6E8` to `#4A566E` |

Contrast: turmeric on night 12.3:1, white on night 19.9:1, green on night 7.6:1, white on the rani band 7.6:1.

What is alive:

- The ground is concentric bands of dyed cloth with white tied dots, counter-rotating slowly like the circles of a garba.
  A wave of larger dots travels outward from the player on every beat.
- Twenty-two mirrors orbit behind the player in two rings.
  Every hit flashes them with a four-point star, and a single flash runs around the ring on the sixteenth notes.
- The tala ring is six mirrors for dadra, with Sam cross-stitched and Khali an empty stitched ring.
- The player's joints carry mirrors and the outline is three stitched colour bands.
- On the floor a rangoli draws itself around its dots, a little further with each correct hit, and completes at the end of the chart.
  A miss erases the last segment.

### 3.5 Motion motifs held in reserve

Warli tarpa dancers (triangle bodies, linked arms, a spiral around a player) are a strong fit for the v2 multiplayer room, one dancer per connected player circling the shared tala ring.
Gond dot-and-dash fills are the proposed skin for a fifth template and for the calibration screen's pulsing target.

## 4. Typography

Two families, both from Google Fonts, both covering Latin and Devanagari in one file.

| Role | Family | Use |
|---|---|---|
| Display | Rozha One (400) | Wordmark, bol glyphs, judgement words, grade title, big numbers, tala names |
| Interface | Anek Devanagari (500, 600, 700, 800) | Labels, captions, buttons, Latin bol transliteration, timers |

Rozha One has the swelling strokes of painted poster lettering and a Devanagari that matches its Latin in weight, so धा and Dha sit together.
Anek Devanagari is a variable family with a compact, sturdy Devanagari that stays legible at 26 px in a 1080 frame.

Fallback stacks:

- Display: `'Rozha One', 'Kohinoor Devanagari', 'Devanagari MT', 'Noto Serif Devanagari', serif`
- Interface: `'Anek Devanagari', 'Kohinoor Devanagari', 'Noto Sans Devanagari', 'Nirmala UI', system-ui, sans-serif`

Sizes in the 1080-wide frame (divide by 2.77 for the size on a 390 px phone):

| Element | Size | Family |
|---|---|---|
| Bol pop at a drum | 104 to 124 | Display |
| Judgement word | 104 | Display |
| Streak number | 132 | Display |
| Bol in the ring centre | 66 to 72 | Display |
| Wordmark watermark | 66 | Display |
| Tala name | 56 | Display |
| Latin transliteration under a bol | 34 to 42, weight 800 | Interface |
| HUD labels | 26 to 30, weight 600 to 700 | Interface |

Minimum text size in a recording is 26.
Nothing smaller survives a feed thumbnail.

Rendering rules:

- All in-canvas text is troika SDF text.
  Build the glyph atlas at load for the full bol set (धा धिं तिं ता ना ती गे के वाह अच्छा ओहो उस्ताद and the tala names) so the first stroke never stalls.
- Shaping matters: धिं and तिं need correct matra and anusvara placement, so use troika's built-in shaping with the font's GSUB tables and verify each glyph string once against the browser's own rendering.
- Poster treatment for display text: an ink outline of 0.07 em, then a second copy offset by 0.075 em down and right in the accent colour with a 0.12 em ink outline.
  In troika this is `outlineWidth` on the main text plus one extra text mesh for the offset copy.
- Plain treatment for interface text on art: ink outline of 7 to 9 units, no offset copy.
- Text never rasterizes from the SVG assets.
  The bol labels inside `tala-ring-teentaal.svg` are a reference layer only.

## 5. Layout of the 9:16 frame

Frame: 1080 x 1920.

### Safe zones

Platform chrome moves between app versions, so these are conservative and should be rechecked against current overlays before launch.

| Zone | Rect | Why |
|---|---|---|
| Top bleed | y 0 to 250 | Status bar, platform header, account row |
| Bottom bleed | y 1500 to 1920 | Caption, audio row, progress bar, navigation |
| Right rail | x 930 to 1080, y 900 to 1500 | Like, comment, share buttons |
| Timeline crop | y 285 to 1635 (4:5) | X and Instagram grid previews crop tall video |
| Action core | y 420 to 1500 (1:1) | Survives a square crop |

Rule: nothing a viewer must read sits outside x 60 to 930 and y 250 to 1500.
Bleed zones still carry art (garlands, pond, borders) so the frame never looks empty when the chrome is absent.
The mockups page has a "Show platform safe zones" toggle that overlays these.

### Placement

| Element | Position | Notes |
|---|---|---|
| Watermark | Top left, x 60 to 330, y 262 to 370 | Wordmark with `airtaal.app` under it, clear of every overlay and inside the 4:5 crop |
| Tala ring | Centre (540, 404), outer radius 160 | The moon of the scene |
| Tala name and tempo | Top right, right-aligned at x 1014, y 270 to 366 | Devanagari name, Latin name and bpm below |
| Intensity | Three diyas under the tala name, y 390 to 430 | One lit lamp per intensity level |
| Play-along streak | Replaces the tala name block, top right | Number, "in a row", percent on the beat |
| Chart progress | Under the watermark, y 400 to 450 | Chart name and a 300-unit bar |
| Player | Head near y 655, feet near y 1530 | The start screen asks the player to step back until they fit |
| Tabla pair | Heads at (341, 1151) and (767, 1153) for a centred player | Anchored to the hips, see section 6 |
| Dhol | Centre (540, 1068), heads at x 292 and x 786 | Worn across the body at the waist |
| Melody instrument | Left edge, x 40 to 230 | Tanpura standing, shehnai or sitar floating below the left arm |
| Bol pops | Outside each drum, at (200, 1030) and (880, 1030), clear of the side rails (pop centre x between 200 and 880) | Tilted 6 degrees away from centre |
| Judgement | Above the struck drum, y 760 to 850 | Never over the face |
| Floor art | y 1480 to 1900 | Near lotuses, kolam, kohbar pond; allowed to be covered |

The right-hand drum is kept left of x 930 so the right rail never hides a hit zone.

## 6. Instruments

### Style

Instruments are the one realistic element in each painted world: warm wood, copper and skin with a gold keyline, so they read as objects you can hit.
They are drawn in the multi-view convention of Indian painting, where the drum body is seen from the side and its head is tilted toward the viewer, so every hit zone is fully visible.
The dhol shows both heads at once for the same reason.

Each instrument has a 12-unit gold keyline behind it and a 4-unit ink outline, so it separates from a dark pond, cream paper and a busy camera image alike.

### Build in Three.js

- Body: `LatheGeometry` from the half-profile paths `#dayan-profile` and `#baya-profile` in `tabla-pair.svg` (x is radius, y is height), with a `MeshStandardMaterial` and one warm key light plus one rim light per template.
  The dhol barrel is a lathe of its outline turned on its side.
- Head: a `CircleGeometry` disc with 48 segments, tilted 55 degrees toward the camera, textured from the head group of the SVG.
  Its vertex shader displaces along the normal with a damped Bessel-like ripple for strikes.
- Straps, gatta, tassels, cushions: the SVG groups as flat textured quads parented to the body.
- Fallback: the whole SVG as one textured quad with the ripple applied in the fragment shader.
  This is what the mockups show and it already reads well.

### Hit zones

Hit zones are single closed paths with stable ids.
The code's hit-zone layout should read them straight from the SVG with `SVGLoader` and test wrist positions against them in the drum's local space.
Each carries `data-bol` and `data-stroke`.

`svg/tabla-pair.svg`, viewBox 0 0 900 500:

| Id | Drum | Bol | Stroke | Shape in the drum group's local coordinates |
|---|---|---|---|---|
| `zone-dayan-rim` | Dayan (right) | Na | open | Ring between ellipses 133 x 75 and 98 x 54 centred (190, 110) |
| `zone-dayan-center` | Dayan | Tin | open | Ring between ellipses 98 x 54 and 54 x 30 centred (190, 110) |
| `zone-dayan-syahi` | Dayan | Te | damped | Ellipse 54 x 30 centred (190, 110), the black spot |
| `zone-baya-open` | Baya (left) | Ge | open | Ellipse 140 x 77 centred (220, 124) minus the syahi |
| `zone-baya-syahi` | Baya | Ke | damped | Ellipse 64 x 35 centred (248, 112), the off-centre black spot |

The drum groups are `#baya` with `transform="translate(24 40)"` and `#dayan` with `transform="translate(516 56)"`.
Each carries `data-anchor` (`leftHip`, `rightHip`) and `data-origin`, the head centre in local coordinates, which is the point pinned to the body anchor.
Zone groups are `#baya-zones` and `#dayan-zones`.
Ring-shaped zones use `fill-rule="evenodd"`, so use the even-odd rule when hit testing.

Resolution order when a wrist lands inside more than one test region: syahi, then center, then rim.
An open hand selects the open stroke of the zone and a closed hand forces the damped stroke of that drum.

`svg/dhol.svg`, viewBox 0 0 820 540:

| Id | Head | Bol | Stroke | Shape |
|---|---|---|---|---|
| `zone-dhol-bass` | Left, the dagga side | Dha | bass | Ellipse 66 x 112 centred (150, 240) |
| `zone-dhol-treble` | Right, the tilli side | Na | treble | Ellipse 54 x 96 centred (670, 240) |

The dhol group `#dhol` has `data-anchor="hipCentre"` and `data-origin="410 240"`.

Hit zones are padded by 12 percent for hit testing only, never visually, so a near miss by the tracker still counts.

### Other instrument ids

- `tabla-pair.svg`: `#baya-body`, `#baya-baddhi`, `#baya-head`, `#baya-gaddi-back`, `#baya-gaddi-front`, `#baya-shadow`, and the same set for `dayan` plus `#dayan-gatta`.
- `dhol.svg`: `#dhol-barrel`, `#dhol-ropes`, `#dhol-strap`, `#dhol-tassels`, `#dhol-head-dagga`, `#dhol-head-tilli`.
- `tanpura.svg`: `#tanpura-string-1` to `#tanpura-string-4`, displaced while the drone sounds.
- `shehnai.svg`: `#shehnai-bell` with `data-emit`, the point sound ribbons leave from.

### The tala ring

`svg/tala-ring-teentaal.svg`, viewBox -360 -360 720 720, origin at the centre.
It is a lotus seen from above with one petal per matra, clockwise from Sam at twelve o'clock.

| Id | Meaning |
|---|---|
| `#ring-teentaal-matra-1` to `-16` | One group per matra, with `data-matra` and `data-role` (`sam`, `tali`, `khali`) |
| `#ring-teentaal-marker-sam` | The X on matra 1 |
| `#ring-teentaal-marker-khali-9` | The O on matra 9 |
| `#ring-teentaal-vibhag-1` to `-4` | Arcs over each vibhag, dashed over the Khali vibhag |
| `#ring-teentaal-beads` | 64 beads, one per sixteenth note |
| `#ring-teentaal-playhead` | Rotates about the origin, driven by `--playhead-angle` when used as inline SVG |
| `#ring-teentaal-pod` | The centre disc that holds the current bol |
| `#ring-teentaal-bol-labels` | Reference layer, hidden unless `--ring-labels: 1` |

Tali petals carry tally ticks (two on matra 5, three on matra 13) instead of numerals, so the ring needs no font.
The Sam petal is larger and red-to-gold, the Khali petal is a dashed empty outline.
Petals already played in the current cycle stay gold, so the ring fills like a clock and empties on Sam.

Other talas reuse the structure with a template-specific unit: eight Madhubani fish for keherwa (`madhubani-fish.svg`) and six mirrors for dadra (`abhla-mirror.svg`).

## 7. Motion

All times are in milliseconds unless they are in beats.
Anything tied to the tala is specified in beats so it scales with tempo.
Easing names: `outCubic` is 1 - (1 - t)^3, `outBack` overshoots by 10 percent, `expDecay(k)` is e^(-k t) with t in seconds.

### Per stroke

| Effect | Trigger | Timing and easing | Three.js build | Cost |
|---|---|---|---|---|
| Drum bounce | Note event for that drum | 9 units down, `expDecay(9)`, done in 350 | Mesh position | Free |
| Membrane ripple | Same | 3 rings, 90 apart, each grows to 2x zone size over 700, alpha `outCubic` to 0 | Head vertex shader with a strike-time uniform, rings in the fragment shader | 1 draw call per head |
| Zone glow | Same | Peak at 0, `expDecay(6)` | Emissive mask from the zone shape, on the bloom layer | Free with bloom |
| Bol pop | Same | Scale 0 to 1 `outBack` in 130, hold to 420, fade and rise 46 units by 620 | Pool of 8 troika text meshes | 8 draw calls worst case |
| Ring bol | Every matra | Scale 1.22 to 1, `expDecay(7)` | One troika mesh, text swapped | Free |
| Ring petal | Every matra | Scale 1.16 to 1 and gold flash, `expDecay(3)` | Per-petal uniform array in the ring material | 1 draw call |
| Water ripple (Baithak) | Stroke | 2 ellipses from under the drum, grow 300 units per second for 1600 | Ring-buffer of 8 ripple origins in the ground shader, also used to displace lotus stems | Free |
| Petal burst (Baraat) | Stroke | 22 petals per hand, life 1500, gravity 620 units per second squared | `InstancedMesh`, 512 instances, vertex-shader ballistics | 1 draw call |
| Mirror flash (Garba) | Stroke | Peak at 0, `expDecay(7)`, four-point star | Per-instance flash attribute, bloom | 1 draw call |
| Hit sparks | Stroke in Play-along | 26 sparks, life 450 | Shared `Points` buffer, 2048 points | 1 draw call |

### Continuous

| Effect | Behaviour | Three.js build | Cost |
|---|---|---|---|
| Playhead | Constant angular speed, one revolution per cycle | Rotation of the playhead mesh | Free |
| Sixteenth bead | The current bead doubles in size | Uniform in the ring material | Free |
| Hand marks | A ring with eight dots at each tracked wrist, drawn over the instruments so the player always sees their hands | 2 instanced quads | Free |
| Hand trails | 260 ms of history per wrist, width 28 to 4, colour by intensity (gold, then sindoor, then white), hidden below 90 units per second | Two ribbon meshes of 24 segments, additive | 2 draw calls |
| Skeleton glow | Lines on the arms only, 5 units, alpha 0.5 rising to 0.9 on the beat | `Line2` on the bloom layer | 1 draw call |
| Head ring | Radius 106, grows 8 on the beat, `expDecay(4)`, plus a slow dotted ring | 2 ring meshes | Free |
| Gold dust, petals in air | 150 to 1500 particles by intensity | `Points` with a soft sprite | 1 draw call |
| Parallax | Layers shift against the head by their depth factor, smoothed over 200 | Layer position | Free |

### Tala events

| Event | What happens | Timing |
|---|---|---|
| Sam | Baithak: light ring from the tala ring at 1500 units per second, lotuses open as it passes with `outBack` over 700. Baraat: fan feathers snap 4 degrees wider and settle. Garba: all mirrors flash at once. Every template: ring empties, Sam petal flares | Wave lasts 1600 |
| Tali | Half-strength version of the Sam response | 2400, sine in and out |
| Khali | Scene dims 42 percent and recovers, `expDecay(1.6)`, over 1.5 beats | Bloom threshold raised for the same time |
| Vibhag boundary | Intensity changes take effect here, see below | Crossfade 1 beat |

### Gestures

| Gesture | Visual | Timing |
|---|---|---|
| Person appears | World fades up from the ground colour, instruments rise 60 units into place, tanpura strings start | 600, `outCubic`, instruments staggered by 120 |
| Head nod locks theka | Ring gains a second, steady outer glow, and a lock tick sounds visually as a single bead flash | 300 |
| Both hands raised, intensity up | One more diya lights, dust count and bloom strength step up, trail colour shifts | On the next vibhag, 1 beat |
| Hands spread, full ensemble | Baithak: every lotus opens and stays open. Baraat: peacock fan opens. Bollywood: spotlights on. Garba: mirror rings double | 2.4 beats, `outBack` |
| Pinch held, tihai armed | The ring pod pulses and three small petals count down the three phrases | Until Sam |
| Tihai lands | Sam response at triple strength, 600 extra particles, body ornament overlay at 30 percent, bloom strength 1.8x | 900, then 1 beat decay |
| Head tilt switches melody | Old instrument slides out to the left, new one slides in | 400, `outCubic` |
| Both fists, pause | World desaturates 60 percent and the ring stops | 300 |
| Person leaves | Instruments sink, ensemble layers fade, drone visuals only | 2000 |

### Intensity levels

| Level | Diyas | Particles | Bloom strength | Trails | Art |
|---|---|---|---|---|---|
| 1 | 1 | 150 | 0.6 | Gold | Base |
| 2 | 2 | 600 | 0.9 | Gold to sindoor | Mid layer joins the beat |
| 3 | 3 | 1500 | 1.2 | Sindoor to white | Body ornament overlay, far layer joins the beat |

### Play-along

| Effect | Design | Timing |
|---|---|---|
| Cue ring | An ellipse concentric with the target zone, the same shape as the zone, closing from 2.5x to 1x | 2 beats, linear, because the eye must be able to extrapolate it |
| Landing ring | A thin dashed outline 7 units outside the zone, always visible | Static |
| Cue colour | Next cue turmeric and 12 wide, later cues white and 7 wide, each with a 17-unit dark under-stroke | Up to 3 cues visible |
| Cue label | The bol rides on top of the ring | Same as the ring |
| Perfect | वाह! with "Perfect" beneath, turmeric with a rani offset, 26 sparks, mirror or lotus response at full strength | In 120 `outBack`, out by 500 |
| Good | अच्छा with "Good" beneath, pale green, half the sparks | Same |
| Miss | ओहो with "Miss" beneath, ivory at 60 percent, no sparks, the cue ring falls 40 units and fades, the drum does not bounce | 400 |
| Streak | The number bumps 10 percent on every hit, and at 10, 25 and 50 the outline bands of the player gain one more band | Bump `expDecay(9)` |
| Streak lost | The number shatters into 12 shards and resets | 350 |

Perfect, Good and Miss are distinguished by word, colour, spark count and the presence of a drum bounce, so colour is never the only signal.

### Reduced motion

With `prefers-reduced-motion`, parallax, khali dimming, shatter and continuous rotation are off, particle counts drop to level 1, and bol pops fade without scaling.
Cue rings and the playhead stay, because they are the game.

## 8. Screens

### Start screen

Mockup frame 5.
The Baithak pond is already alive behind the UI, with no player in it, so the first second shows what the product is.

- Wordmark at 190, with the line हवा में ताल बजाओ beneath it.
- The tala ring with its bol labels showing, and the tabla pair below it.
- One instruction: "Stand back. Raise your hands. Play."
- One button, "Start playing", 640 x 116, gold, with a ring that pulses once per beat.
  It unlocks audio and asks for the camera.
- One privacy line: "Your camera stays on this device. Nothing is uploaded."
- Mode toggle (Jam is preselected) and four template cards (Classical Baithak is preselected), so a single tap is enough.

Each template card is a small arched panel showing that tradition's key motif on its ground colour, with the name in Devanagari and Latin.

### Camera permission and framing

After the tap, a body outline in the template's outline style shows where to stand, with the line "Step back until you fit".
The outline fills with gold from the feet up as shoulders, hips and wrists are found, and the scene starts when it is full.
On a phone held in the hand the line reads "Prop your phone up and step back".

### Calibration (first Play-along only)

Five seconds, eight beats.
A single lotus bud at the centre opens on each beat and the player claps or strikes with it.
Copy: "Hit with the flower."
The result is silent unless the offset is over 250 ms, in which case: "Your camera is running slow. Try better light."

### Recording

- Record button: bottom centre, DOM, 124 px circle with a sindoor core.
- Countdown: 3, 2, 1 as full-height Devanagari numerals (३ २ १) in the display face at 600, one per beat of the current tempo, each scaling 1.3 to 1 and fading.
  The countdown is in the canvas so the clip starts on Sam with a clean first frame.
- While recording: the button core becomes a rounded square, a sindoor arc fills around it over 30 seconds, and a timer pill above reads "0:12 / 0:30".
  None of this is in the canvas.
- In the canvas while recording: nothing extra.
  The watermark is always present, so a recording is exactly the live view.
- Auto-stop lands on the next Sam after the cap, so every clip ends on a resolved beat.

### Share sheet

A bottom sheet over the paused scene.

- The clip plays looped in a 9:16 preview at 60 percent of the sheet height.
- Primary button: "Share" (Web Share on mobile) or "Download" on desktop.
- Secondary: "Copy caption", "Record again".
- Suggested caption, editable: "I just played tabla in the air. Your turn: airtaal.app".
- In Play-along the caption is "94% on teentaal. Beat me: airtaal.app".
- After a Jam the sheet also offers "Save beat poster".

### Result card

Mockup frame 4.
This is the last frame of every Play-along recording and is held for 2.5 seconds, so it is also the screenshot.

- The player's best frame (the one with the highest wrist speed during a Perfect) sits in a round medallion, outlined in the template's style.
- Sixteen petals ring the medallion, one per matra, each filled by the player's accuracy on that matra across the whole run.
  Gold is mostly Perfect, pink mostly Good, a dashed outline mostly missed.
  This makes every card different and shows where in the cycle the player is weak.
- Grade title in Devanagari at 196 with the Latin beneath.
  The four grades are उस्ताद Ustad (95 and up), कलाकार Kalakar (85 and up), शागिर्द Shagird (70 and up), रियाज़ी Riyaazi (below 70).
- Three numbers: percent on the beat, best streak, perfect hits.
- A strip of 64 dots, one per hit in order, as a fingerprint of the run.
- A gold pill with the challenge: "Beat my 94% at airtaal.app".
- Everything sits between y 250 and y 1500.

Entrance: medallion scales in with `outBack` over 500, petals fill clockwise over one cycle of beads at 30 ms each, the title stamps in at 700 with a 6-unit shake, numbers count up over 600.

### Beat poster

Mockup frame 6.
A still image, 1080 x 1350 (4:5) for image posts, with a 9:16 variant that adds the player's cut-out below.

- A lotus grown from the session: one ring of petals per cycle, innermost first, one petal per matra.
- Petal length is stroke strength.
- Petal colour is what was played: gold for both drums, pink for dayan alone, red for Sam, a dashed outline for a rest.
- Off-beat strokes are gold seeds between the petals.
- The centre carries the tala name, beat count and tempo.
- Title line, a one-line summary (strokes, cycles, seconds, date), wordmark and address.

Each template renders the poster in its own tradition: lotus on indigo for Baithak, a fish-scale wheel on paper for Baraat, a bandhani dot wheel on black for Garba.
The poster is rendered by the same Three.js scene to an offscreen target at 2x and exported as PNG.

## 9. Performance budget

Target: 30 fps or better on a 2020 laptop with integrated graphics and on a recent mid-range phone, while MediaPipe is running and MediaRecorder is encoding.

| Item | Budget |
|---|---|
| Frame time for rendering | 12 ms of the 33 ms frame, the rest belongs to tracking and encoding |
| Draw calls | 60 or fewer |
| Instanced particles | 1500 at level 3, 150 at level 1 |
| Textures | 48 MB of GPU memory, backdrop layers at 1080 x 1920, atlases at 2048 |
| Render target | 1080 x 1920 when recording, device size otherwise, pixel ratio capped at 1.5 |
| Bloom | Selective, half resolution, 5 mip levels, only layers 2, 4 and 6 |
| Player mask | 256 x 256 mask, outline blur at quarter resolution |
| SDF text | 12 meshes live at most, atlas prebuilt |
| Overdraw | No more than 3 full-screen transparent layers |

Quality ladder, stepped down automatically when the frame time averages over 30 ms for two seconds:

1. Halve particles and drop bloom to 3 mip levels.
2. Turn off head parallax and water displacement.
3. Switch the player from cut-out to window mode and instruments from meshes to textured quads.
4. Render at 720 x 1280 and upscale.

Step 3 changes the look, so the recording keeps whatever step was active when it started.

The mockups use Canvas 2D as a stand-in and measure under 4 ms of script time per frame for all six frames together, which says the motion design itself is cheap and the budget is spent on the camera, the mask and bloom.

## 10. Asset index

| File | Contents |
|---|---|
| `svg/tabla-pair.svg` | Baya and dayan, hit zones, lathe profiles |
| `svg/dhol.svg` | Dhol with both heads, hit zones |
| `svg/tala-ring-teentaal.svg` | Sixteen-petal lotus ring |
| `svg/backdrop-baithak.svg` | Pichwai pond: `#bk-ground`, `#bk-stars`, `#bk-trees`, `#bk-water`, `#bk-layer-far`, `#bk-layer-mid`, `#bk-layer-near`, `#bk-frieze`, `#bk-border` |
| `svg/backdrop-baraat.svg` | Madhubani frame: `#br-ground`, `#br-sprigs`, `#br-pond`, `#br-toran`, `#br-border` |
| `svg/lotus.svg` | `#lotus-petal`, `#lotus-bud`, `#lotus-half`, `#lotus-full`, `#lotus-leaf`, with the bloom formula in its description |
| `svg/madhubani-fish.svg` | One fish, the keherwa ring unit |
| `svg/peacock-feather.svg` | One feather, origin at the quill base |
| `svg/abhla-mirror.svg` | One mirror, `#abhla-glass` takes the flash |
| `svg/tanpura.svg`, `svg/shehnai.svg` | Drone and melody instruments |
| `mockups.html` | Six frames with live motion |

Notes for the build:

- Each `.bk-lotus` in the Baithak backdrop has `data-layer` and `data-phase`, and each depth layer has `data-parallax`.
  The static lotuses are the fallback; when the renderer drives blooming it hides them by setting `--bk-lotus-vis: hidden` and instances `#lotus-petal` at the same positions.
- The lotus is one parameter, openness from 0 to 1, and the petal angles are given in `lotus.svg`.
- No asset embeds raster data or depends on a font.
- `mockups.html` accepts `?t=10.7` to freeze time, `?only=3` to show one frame at full height, and has toggles for safe zones and larger frames.

Not yet drawn: the sitar, the Bollywood Stage backdrop and the Garba Night backdrop (the Garba ground is fully generative and is specified by the mockup code).

## 11. Decisions to confirm

1. Player cut-out by segmentation mask, with the framed window as the fallback, rather than the window as the default.
2. Pichwai for Classical Baithak, using the lotus pond and night sky only and no devotional figures.
3. Judgement words in Hindi first (वाह, अच्छा, ओहो) with English beneath, and grade titles Ustad, Kalakar, Shagird, Riyaazi.
4. Beat poster at 4:5 as the primary export.
5. Watermark top left in every recording, with no option to remove it.
