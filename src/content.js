// All authored content: rhythms, finds, words. Positions are 16th-note slots; L = low voice (left key), H = high voice (right key), g = ghost.
// Odd 16ths are swung to sit in the shuffle of the music.
const slot = n => (n + (n % 2 ? 0.16 : 0)) / 16;
const P = s => s.trim().split(/\s+/).map(t => ({ pos: slot(parseInt(t)), voice: t.includes('H') ? 1 : 0, ghost: t.includes('g') }));

export const METALS = {
  silver: { motif: P('0L 6H 12H'), note: 'limps, and rings' },
  iron:   { motif: P('0L 4L 8L 12L'), note: 'marches, and thuds' },
  gold:   { motif: P('0H 4L 6L 12H'), note: 'hums, unhurried' },
  bronze: { motif: P('0L 8H 10H 12L'), note: 'waits, then tolls' },
  bone:   { motif: P('0L 2H 8L 10H'), note: '' },
};

export const SITES = [
  { metal: 'silver', item: 'item_thimble', bpm: 88, steps: 10, name: 'Silver Thimble', value: 6,
    text: 'It belonged to Edith, who mended everyone. There is a hole in the top, worn from the inside.',
    rounds: [P('0L 8H'), P('0L 6H 12H'), P('0L 6H 8L 12H')] },
  { metal: 'iron', item: 'item_nail', bpm: 90, steps: 8, name: 'Coffin Nail', value: 0,
    text: 'Square-cut, forged by hand. There were eight of these. Now there are seven.',
    rounds: [P('0L 4L 8L 12L'), P('0L 4L 8L 10H 12L'), P('0L 2H 4L 8L 10H 12L')] },
  { metal: 'gold', item: 'item_ring', bpm: 94, steps: 8, name: 'Garnet Ring', value: 14, memory: true,
    text: 'Inside the band: "Till death." Below it, in a newer hand: "and a little after."',
    rounds: [P('0H 4L 6L 12H'), P('0H 4L 6L 10H 12H'), P('0H 3L 6L 8H 11L 14H')] },
  { metal: 'silver', item: 'item_locket', bpm: 96, steps: 8, name: 'Mourning Locket', value: 11, ghosts: true,
    text: 'A lock of hair, and "ever thine." Scratched on the back with a pin: "When it plays your own tune, give it silence."',
    rounds: [P('0L 6H 9Lg 12H'), P('0L 3Hg 6H 8L 12H'), P('0L 6H 8L 10Hg 12H 14L')] },
  { metal: 'iron', item: 'item_key', bpm: 98, steps: 8, name: 'Mortsafe Key', value: 0,
    text: 'It opens the cage over a grave. The cage was never there to keep thieves out.',
    rounds: [P('0L 4L 8L 12L'), P('0L 4L 6H 8L 12L 14H'), P('0L 2H 4L 7Hg 8L 10H 12L')] },
  { metal: 'bronze', item: 'item_bell', bpm: 102, steps: 8, name: 'Safety Bell', value: 9, ghosts: true, memory: true,
    text: 'Buried with its string tied to a finger, in case of a mistake. The string has been pulled recently.',
    rounds: [P('0L 8H 10H 12L'), P('0L 4Hg 6L 8H 10H 12L'), P('0L 3H 6Lg 8H 10H 12L 14H'), P('0L 2Hg 4L 8H 10H 11L 14H')] },
];

export const ORDER = [{ metal: 'silver', need: 2 }, { metal: 'gold', need: 1 }, { metal: 'bronze', need: 1 }];

export const CLIENT = 'The Widow Harrow';
export const INTRO = [
  'You are the one who listens. Good. I was told you never dig blind.',
  "My late husband's family took everything with them. I should like it back: two silver, one gold, one bronze.",
  'Leave the iron where it lies. It is not treasure. It is what holds them down.',
  'And if the ground ever plays you your own tune, let it finish alone.',
];
