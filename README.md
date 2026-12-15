# Framewright

A private, offline-first video editor for short-form and long-form video. Every tool is unlocked: no account, no subscription, no watermark, no export limits, nothing uploaded.

All five phases are in: the editor, transitions and captions, pro colour/masking/audio, on-device AI tools, **desktop and phone apps**, and the performance work. It runs in a browser, as a desktop app (Windows, macOS, Linux) or as a phone app (iOS, Android) — see [docs/NATIVE.md](docs/NATIVE.md). See [ROADMAP.md](ROADMAP.md) for exactly what's done and what's next.

## Run it

Requires Node 20+.

```bash
npm install
npm run dev          # http://localhost:5173 (use --host to open it from your phone on the same Wi-Fi)
npm run build        # production build in dist/ (installable PWA, works offline once opened)
npm run build:single # one self-contained HTML file in dist-single/ (fonts and all)
npm test             # unit tests
npm run test:e2e     # end-to-end tests in Chromium (desktop + phone viewports)
npm run bench        # performance benchmarks (results in tests/perf/results/)

npm run desktop        # run the desktop app (Electron) from source
npm run desktop:linux  # build the Linux AppImage into release/ (also :win, :mac on those systems)
npm run mobile:sync    # copy the web build into the android/ and ios/ projects
xvfb-run -a node tests/desktop/smoke.mjs release/linux-unpacked/framewright   # desktop smoke test
```

**AI tools need the installed/standalone app** (not the embedded web view): auto-captions download a speech model once, and background removal / face finding load models bundled in `dist/vendor/`. `npm run build` copies these in automatically.

For the fastest transcription, serve with these headers so the speech engine can use several CPU cores (optional):
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.

To put it on your phone: serve `dist/` over HTTPS (any static host or your own server), open it in Safari/Chrome and choose **Add to Home Screen**. It then opens full-screen and works without internet.

**Best browsers:** current Chrome, Edge or Safari (16.4+). Firefox 130+ also works. The export dialog only offers the codecs your device can actually encode (for example, some browsers export AV1 or VP9 instead of H.264).

## Installing the full app (for the AI tools)

The embedded link is great for quick edits, but auto-captions, background removal and face-following need the full app, because it ships model files and can download the speech model.

1. Unzip `framewright-app.zip` (the ready-built `dist/` folder).
2. Upload the folder to any static web host over HTTPS — Netlify Drop, Cloudflare Pages, GitHub Pages, or your own server. No backend is needed.
3. Open that address on your phone or computer and choose **Add to Home Screen / Install**. It then opens like an app and works offline; the speech model downloads the first time you use auto-captions.

(Opening `index.html` straight from a folder won't work: browsers block the background workers on `file://` pages.)

## Quick workflow (Shorts / TikTok)

1. Home → **TikTok** (1080×1920).
2. **Media** → Import (or drop files on the preview). Tap **+** on a clip to add it at the playhead.
3. Select a clip → **S** (or the split button) to cut; drag edges to trim; **Shift+Del** to ripple-delete.
4. **Audio** → import your music → **+**.
5. **Text** → pick a style → edit in the inspector; tap a layer in the preview to drag, pinch or scroll to scale.
6. **Effects / Filters** with a clip selected.
7. Tap a **◇** between two clips → pick a **transition**.
8. **Captions** → import an SRT/VTT → pick a style → set words per caption to 2 → Re-cut.
9. Or **AI tools** → **Auto-captions** to have them written for you, **Remove silences** to tighten talking bits, **Highlight finder** to pull the best 30 s out of a long gaming session, **Auto-reframe** to turn landscape gameplay vertical.
10. Select a clip → inspector **Colour** tab to grade it (or **Adjust → Add adjustment layer** to grade everything at once); turn on **Scopes** under the preview.
11. **Cutout** tab for masks and green screen; **Audio** tab for voice clean-up, reverb, normalise and auto-duck; **Speed** tab for ramps and freeze frames.
12. **Stickers** for reactions, shapes and emoji (they pop in; change motion in the Animate tab). **Templates** to start from a ready-made edit and drop your clips into the numbered slots. **Brand** to keep your colours, fonts, logo and intro/outro and apply them in one tap.
13. **Design mode:** Elements → Backgrounds (speed lines, sunburst…), Design pieces (glow ring, countdown, answer buttons); drag, resize and rotate on the preview with snapping guides; Transform tab to align and change layer order. **Templates → Quiz maker** builds quiz rounds for you in five styles: *Who’s that?* (zoomed / hidden picture, text answers), *Spot the real shiny* (normal + shiny, two decoy colourings made for you), *Spot the fake shiny* (three real shinies and one made-up recolour), *Odd one out* (four pictures, optional reveal note) and *Detail detective* (the real picture plus three copies with one small mistake each — a wrong colour, a missing marking, a detail drawn bigger, or the whole picture mirrored — circled at the reveal). For the four-picture styles, type Pokédex numbers and tap **Fetch** to download the official artwork (from PokeAPI’s public sprite collection on GitHub — only the number is sent); it’s saved as a local picture, so preview and export work exactly as with your own files. **Fill rounds from a generation** works in all five styles: pick Gen 1–9 (or all of them) and how many rounds, and it fetches a whole video’s worth at once. *Who’s that?* gets the official picture, the Pokémon’s English name as the right answer and three other names from the same generation (ones that share a type). *Odd one out* gets questions with exactly one answer, worked out from PokéAPI (pokeapi.co): either three Pokémon with the exact same typing and one with a different typing (“NOT PURE WATER”, “NOT GRASS/POISON”), or three that evolve the same way and one that evolves by level-up (“NOT FIRE STONE EVO”, “NOT TRADE EVO”). Each round is checked so no other card can also be argued for, and never has four different first types. Fewer rounds come out of small or used-up generations, and the app says so. *Spot the fake shiny* rounds get “FAKE RECOLOR” as their note. Each style remembers which Pokémon you’ve used, so the next video carries on without repeats. Reveal notes always stay on one line (long ones get smaller letters). Only Pokédex numbers go out to PokéAPI and the artwork host; the answers are kept on the device.
14. **Export** → MP4 → 1080p → Save.

## Post planner

Schedule a finished video to YouTube, Instagram and TikTok at once — shared or per-platform captions, titles and hashtags, a weekly posting queue and a calendar. In the desktop app it can post for you once you connect your accounts (your own free developer access for each platform); everywhere else it reminds you at the time with the caption copied and the video ready to share. Set-up and limits: [docs/POSTING.md](docs/POSTING.md).

## Newer quiz types and creator extras

**Four more quiz types** in the Quiz maker (all with *Fill rounds from a generation*, the used-Pokémon list and the same red arcade look): **Guess the cry** (four pictures; the answer’s cry comes from PokéAPI and plays near the start of the round and again halfway through the countdown — it’s downloaded to the device and mixed into the exported video’s sound track, and the reveal note is the name), **Zoom out / pixels** (one big card that starts ~4.5× zoomed in on a solid part, or blocky, and clears over the countdown; the name appears in a green pill), **Higher or lower** (two cards A and B and a question like “WHO IS HEAVIER?”; both values are shown at the reveal, weight in kg and height in m) and **Pokédex entry** (a quote box with a short English Pokédex entry, the Pokémon’s name replaced by _____, above the four cards). Reveal labels are always one line (the letters shrink to fit).

**Guess the fusion** (Quiz maker → *Guess the fusion*): each round has a **Head #** and a **Body #** box (Pokédex numbers 1–251) and a **Fetch** button, or you can add your own pictures. Fetch brings down the fused sprite, trying three public sources in order until one loads — the fan-made sprite (ifd-spaces CDN `custom/`), the auto-generated one (`generated/`), then the Infinite Fusion GitLab sprite repository — each loaded as plain bytes first, then (if that fails) through an `<img crossOrigin="anonymous">` redrawn to a PNG, then (last resort, for sites that show a picture but don’t allow other sites to copy it) through the free wsrv.nl image helper — only the public sprite address is sent, and a tick-box under *Fill rounds* switches it off. If nothing loads, the error says why for each source; plus both originals’ official artwork and their names (PokéAPI). *Fill N rounds* picks random pairs from Gen 1 and 2; if a pair’s pictures won’t load it quietly swaps in a new random pair (up to 15 retries per round) instead of showing an error. During the countdown the pixel-art sprite sits large on a clean card (drawn with hard edges so it stays crisp); at the answer the card shrinks up, the two originals pop in side by side with a bold **+** between them, and one green pill names both (e.g. CHARIZARD + SNORLAX), letters shrinking so it never wraps. Everything is fetched once, kept as ordinary local files, and the export only ever sees local pictures (no cross-site errors). Used pairings are remembered so *Skip ones I’ve already used* works for fusions too. Sprites and artwork belong to their creators; only the two numbers are ever sent.

**Creator extras** (Quiz maker, under the options): **Add 5s End Screen** (on by default for 16:9 projects, off for 9:16 so Shorts loop cleanly) adds “WHAT WAS YOUR SCORE? COMMENT BELOW 👇” in a middle panel, leaving the sides clear for YouTube’s end-screen video and subscribe buttons; **Channel watermark** (default @WhoDatMon, 35% opacity near the bottom edge of every frame); quizzes of 10+ rounds get **HALFWAY!** and **FINAL ROUND!** badges beside the round counter; quizzes of 15+ rounds can switch on a **Difficulty Ramp** (thinking time +1 s for the first third, as chosen for the middle, −1 s for the last, labelled EASY / MEDIUM / HARD). After exporting a quiz, the export screen shows **YouTube chapters** (the start of every round, one-tap copy; YouTube only makes chapters if each is 10 s or longer, and the app warns when yours are shorter) and a **Social caption** (hook, call to action and exactly five hashtags for the quiz type). The **used-Pokémon list** is saved on this device for every quiz type; the **Backup** link beside the counter copies it as text and restores it.

## Pause Challenge

**New pause challenge** on the projects screen (or **Templates → Pause Challenge** in the editor) builds a 6-second 9:16 “pause on the target” video. Pick proper Pokémon TCG card fronts by set — the target card, a pool from the whole set or cards you tick — or add your own pictures (anime stills, anything). Two styles: **Rapid cycle**, where one picture changes every few frames and viewers pause and screenshot what they land on, and **Red circle**, where pictures travel sideways through a fixed red ring and the target is exactly in the middle for a moment. Hook, call to action, watermark, length, speed, target appearances, shuffle seed, background (animated style or your own picture/video) and tick/pop sounds are all adjustable, with a live preview you can scrub frame by frame and jump to each target appearance. Card fronts are fetched from TCGdex when you make the video and kept as ordinary pictures in the project — only the set and cards you choose are requested, and no card scans are bundled with Framewright. If the card library can't be reached, your own pictures still work.

## Save 16:9 Thumbnail

In the Quiz maker, the four-picture styles (*Spot the real shiny*, *Spot the fake shiny*, *Odd one out*, *Detail detective*) have a **Save 16:9 Thumbnail** button under the round preview. It saves a crisp 1920 × 1080 PNG of the round you’re previewing: its four pictures as a neutral A/B/C/D grid on the right (no answer shown, nothing dimmed or glowing), your quiz background, and on the left the number of rounds in big yellow outlined letters (“30 ROUNDS”) over a bright green pill with the quiz type (“REAL VS FAKE” for both shiny styles, “ODD ONE OUT”, “DETAIL DETECTIVE”). The count is the rounds that are ready to add (all your listed rounds if none are ready yet). All four pictures must be chosen first. It’s drawn on your device with the same engine as the video — nothing is uploaded.

## Quiz-first mode

On by default. The projects screen leads with a big **New quiz video** button: one tap makes a 9:16 project and opens the Quiz maker on it. In the editor, the tool bar shows just **Quiz maker** (plus **Edit** when a clip is selected) and **More tools**, which brings back every other tool; **Fewer tools** tucks them away again. Other video sizes are under “Start a different kind of video”. Nothing is removed — switch it off with the **Quiz-first** tick box on the projects screen, or from the ⋯ menu in the editor. The choice is remembered on that device.

## Kids Studio

A simpler, big-button editor for children, opened from the **Kids Studio** button on the projects screen. A grown-up enters the child's name and picks a 4-number PIN; Kids Studio then stays on (even after the app is closed) until the PIN is entered — or, if it's forgotten, a two-digit long multiplication is answered.

Inside: add photos and videos, trim, split, copy, reorder, speed (slow-mo to 4×, reverse), filters, fill/fit, the clip's volume; text (six styles, colours and entrance animations), emoji or photo stickers with motion, original background tunes (made in the app — no licensed music), sound effects, voiceovers and transitions. Drag and pinch stickers and text on the picture; **Undo** is always there. **Save video** makes an MP4 and, on iPhone, offers *Save Video* to Photos. Kids only see their own videos; a grown-up can open any of them in the full editor (marked 🧸).

## Architecture

```
src/
  core/        Pure TypeScript, no browser APIs. Unit-tested.
    types.ts        Project model (serialisable; same on every platform)
    timeline.ts     Immutable timeline ops: add, move, trim, split, ripple, speed, detach audio, snapping
    history.ts      Undo/redo (snapshots with structural sharing, coalesced drags)
    keyframes.ts    Interpolation (incl. Bézier), keyframe paths for any property, rebasing on trim/split
    masks.ts        Mask shapes, outlines, animation
    grade.ts        Colour grade maths (curves, wheels, HSL), .cube LUT parse/bake/write, chroma key
    audioFx.ts      Audio effect catalogue, normalise, speech detection, ducking
    motion.ts       In/out/loop motion presets;  stickers.ts  original sticker pack (SVG)
    templates.ts    Slots, fill, project ⇄ template;  builtinTemplates.ts  starter templates
    brand.ts        Brand kits: restyle, logo placement, intro/outro
    quiz.ts         Quiz maker (rounds → clips);  pauseChallenge.ts  Pause Challenge maker (rapid cycle + red circle);  sfx.ts  synthesised sound effects;  music.ts  quiz background loops + ducking;  snap.ts  smart guides, align, distribute
    effects.ts      Effect catalogue + colour-matrix maths
    transitions.ts  Transition catalogue, windows at cuts, extended source timing
    captions.ts     SRT/VTT parse + write, word timing, chunking, caption operations
    analysis.ts     Silence, filler words, scenes, highlights, reframe paths, tracking → keyframes, range cutting
    projectIO.ts    Versioned project file format, validation, migration defaults
    presets.ts, defaults.ts, time.ts
  engine/      Browser media engines
    media.ts        Import, probing (Mediabunny → <video> fallback), fingerprints, thumbnails, waveform peaks
    compositor.ts   Draws one frame (shared by preview AND export: what you see is what you get)
    effectsRender.ts, textRender.ts (incl. spoken-word highlight), transitionRender.ts
    gpu.ts          WebGL colour pipeline (matrix, grade, LUT, chroma key)
    maskRender.ts   Mask compositing;  scopes.ts  histogram / waveform / vectorscope
    audioChain.ts   Web Audio effect chains (shared by preview and export) + AudioWorklets
    player.ts       Live preview: <video> elements synced to a clock, audio through Web Audio, level meters
    audio.ts        Volume envelopes; chunked offline mixdown for export (bounded memory)
    exporter.ts     Frame-accurate export via WebCodecs + Mediabunny muxers; GIF, WAV, MP3, stills
    media.worker.ts Background jobs: audio analysis, preview proxies, scene/motion analysis, point tracking
    asr.worker.ts   On-device Whisper transcription (transformers.js)
    ai.ts           AI orchestration: transcription, MediaPipe (background removal, faces), local image generation
    recorder.ts     Screen / camera / voiceover recording (streamed, then re-packaged for smooth scrubbing)
    renderCache.ts  Background rendering of heavy timeline sections
    mediaSource.ts  Media bytes from a Blob (browser) or a local URL (desktop, used in place)
  platform/      Platform integrations: file saving, streamed export sinks, native bridge (desktop/phone), wake lock
  storage/       IndexedDB, crash recovery, optional sync folder
desktop/       Electron shell (main process + preload bridge), packaging via electron-builder.yml
android/, ios/ Capacitor phone projects (web build copied in by `npx cap sync`)
.github/workflows/build-apps.yml   Builds Windows/macOS/Linux/Android/iOS on GitHub's machines
  ui/            React UI: Home, Editor, Timeline, Preview, Inspector, panels, dialogs, shortcuts
```

Key decisions:

- **One render path.** The compositor takes a project, a time and a "frame source". Preview feeds it live `<video>` frames; export feeds it frame-exact decoded frames. Effects, text and transforms are therefore identical in both.
- **Immutable project data.** Every edit returns a new project, so undo/redo is reliable and the engine is easy to test.
- **Non-destructive.** Imported files are copied into browser storage (deduplicated by content). Originals are never written to or deleted.
- **Bounded memory.** Audio is decoded and mixed in 5-second chunks, and video frames are streamed, so long gaming recordings export without loading the whole file.
- **Honest gaps.** Unbuilt features appear in the UI as "Planned · Phase N" and are listed in ROADMAP.md.

## Project files

Projects autosave to the device. **… → Save project file** writes a `.framewright.json` containing the whole edit and media references (not the media itself). Opening it on another device asks you to re-link any media that isn't there; files are matched by content fingerprint.

## Keyboard shortcuts (desktop)

Space play/pause · S or Ctrl+B split · Del delete · Shift+Del ripple delete · Ctrl+D duplicate · Ctrl+Z / Ctrl+Shift+Z undo/redo · ←/→ frame step (Shift = 1 s) · ↑/↓ previous/next edit point · , / . nudge clip · M marker · T text · +/− zoom · Ctrl+S save · Ctrl+E export · ? shortcut editor (all rebindable).

## Licences

Your code: private. Third-party components are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
