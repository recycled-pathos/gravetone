# GRAVETONE: module contract
Static site for GitHub Pages. Plain ES modules, no bundler, no CDN. Relative paths only. Importmap in index.html maps
`three` -> ./vendor/three/three.module.js and `three/addons/` -> ./vendor/three/addons/ (postprocessing, shaders, loaders, utils are vendored).

## The game
First person, night, foggy Victorian churchyard on a moor. You are a detectorist hired by a strange client. Keys: LEFT / RIGHT / SPACE only.
- SWEEP: swing the detector left/right alternately ON each beat (~88-104 bpm). On-beat sweeps step you forward along the path.
- LISTEN: you stop over a buried thing. It sings a 1-bar rhythm. Each metal has its own rhythm + timbre. Appraise by ear: dig (SPACE) or walk on (keep sweeping).
- DIG: call-and-response. One bar the metal sings, next bar you play it back with LEFT (low voice, 0) / RIGHT (high voice, 1). 3-4 rounds, each opens the earth further.
- GHOST notes: some notes in the call are not the metal's (whispery, sick red). Do not answer them.
- REVEAL: the find rises and turns in lantern light, with an item card.
- FINALE: something in the last grave calls. It repeats YOUR rhythm back. The last call must be met with silence. Then dawn.
Metals: silver, iron, gold, bronze, bone(finale). Unrest 0..1 rises with mistakes and with digging iron (iron holds the dead down).

## Look
Painterly, moody, restrained gothic. Palette: ink #07090c, fog blue-grey #8fa3ad, lantern amber #ffb45a, signal verdigris #6fe3c1, wrong-red #c8402f, bone #e8dfc8.
Metal colours: silver #cfe3f2, iron #8a7a70, gold #ffc65a, bronze #c98a4b, bone #e8dfc8, ghost #c8402f.
Target 60fps on a laptop iGPU at 1080p. Everything pulses subtly on the beat.

## src/transport.js (exists) class Transport: beatToTime, timeToBeat, setBpmAt, bpmAt. Bars are 4 beats.

## src/audio.js  -> export function createAudio()
100% synthesised WebAudio (no samples). Returns object:
- ctx, transport (Transport), master
- start(): resume ctx, start transport ~0.3s ahead, begin a lookahead scheduler (25ms timer, 150ms+ horizon) which plays the music from transport beats
- setScene(name): 'title'|'walk'|'listen'|'dig'|'reveal'|'finale'|'dawn': crossfades music layers musically (no hard cuts)
- setUnrest(u), setSweepQuality(q 0..1): fuller groove as the player sweeps well
- note(metal, voice 0|1, time, {gain=1,pan=0,player=false}): metal's voice at exact ctx time. metal may be 'ghost'
- sweep(dir -1|1, quality 'perfect'|'good'|'miss', time): detector whoosh+hum, panned
- strike(voice, quality, time): trowel/earth thunk under the player's note; miss = dull ugly scrape
- setSignal(metal|null, strength 0..1, pan): detector electronic hum bed near a target
- sfx(name, time?): 'uiMove','uiConfirm','digOpen','reveal','ruined','unrest','step','bell','breath','heartbeat','silence','goodRound','badRound'
- mute(ms): duck everything to near silence and back (used for the finale's silence); setMuted(bool)
Key D minor (chords per bar Dm Bb Gm A). low voice/high voice of every metal must sound good over all of it.

## src/world.js -> export async function createWorld(canvas, onProgress)
Three.js scene. Returns object:
- resize(), render(dt, s) every frame; s={beat (float), beatPhase 0..1, barPhase 0..1, unrest 0..1, time}
- setMode('title'|'walk'|'listen'|'dig'|'reveal'|'finale'|'dawn'|'taken'): eases camera/lights/fog to that framing
- step(quality): advance one pace along the path (eased dolly + head bob). Path must be endless/recycled (about 100-140 steps in a run), graves flanking it
- sweep(dir, quality): coil swings to that side in ~1 beat with an expanding glowing ring over the ground (verdigris; dull when 'miss')
- setSignal(metal|null, strength): coil/dial glow + faint light seeping from the ground ahead
- beginSite(metal, kind='grave'|'open'|'caller'): place a grave plot with headstone just ahead of the camera; endSite(): it falls behind as you walk
- callNote(voice, metal, isGhost): pulse at the dig spot (light, ring, dust); voice 0 left-ish, 1 right-ish
- strike(voice, quality): trowel stab with dirt burst on that side
- setDig(open 0..1): pit opens progressively (eased)
- reveal(itemId, metal) / hideItem(): object rises, spins, in lantern light, sparkle
- finale(stage 0..3): the caller stirs: lights die, something pale in the open grave/fog, stage 3 = it looks at you
- flash(colorHex, strength)
Models are loaded from assets/models/*.glb; every one needs a procedural fallback if missing, so the game always runs.

## assets/models/*.glb (Blender, +Y up on export, metres, origin at base centre, face toward +Z in three.js)
grave_cross, grave_round, grave_slab, grave_obelisk, grave_angel, grave_broken, chapel, tree_a, tree_b, fence, lychgate, lantern, detector, trowel,
item_locket (silver), item_nail (iron), item_ring (gold), item_bell (bronze hand bell), item_thimble(silver), item_key (iron), item_tooth (bone jaw with gold tooth), caller (pale shrouded veiled figure, hands reaching, bust up is what is seen)
Items normalised to about 1 unit tall, origin at centre. detector: origin at the hand grip, shaft extends toward -Z and down, with a child node named "coil" at the end.

## src/ui.js + style.css -> export function createUI(root)
DOM + one canvas dial. Returns object:
- setLoading(p 0..1|null); showTitle(); hideTitle()
- drawDial(d) every frame. d={mode:'hidden'|'sweep'|'listen'|'call'|'answer'|'silence', beatPhase, nextDir -1|1 (which side the next beat wants), barPhase 0..1, notes:[{pos 0..1, voice 0|1, ghost, state:'hidden'|'heard'|'perfect'|'good'|'miss'|'wrong'}], unrest, metal, signal 0..1}
  The dial is an antique detector gauge (bottom centre, wide arc): in sweep the needle swings side to side, reaching the extremes exactly ON the beat;
  in listen/call/answer the needle crosses the arc left->right once per bar (barPhase), voice 1 marks on the outer track, voice 0 on the inner track.
- judge(quality 'perfect'|'good'|'miss'|'wrong', early -1|0|1)
- prompt(html|null): one line of key instruction; `<k>←</k>` renders as a key cap
- say(speaker, text) / say(null)
- setOrder([{metal, need, have}]) ; setBook([{metal, pattern:[{pos,voice}], note, known:bool}] | null): field-book strip that shows each metal's rhythm as notation
- setRound(i, total)|setRound(null); setUnrest(u); setCombo(n)
- itemCard({name, metal, condition, value, text}|null)
- results({title, body, rows:[[label,value]], rank, ending})|null
- fade(to 0..1, ms, colour='#07090c') -> Promise
UI never handles keys; game.js does.

