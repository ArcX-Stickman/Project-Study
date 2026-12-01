// Hero skins. A skin re-colors a pixel sprite: `remap` swaps palette letters (see public/pixel.js).
// price = gems; trials = number of Mastery Trials you must have passed to claim it (free).
export const SKINS = [
  { id: 'knight:classic', hero: 'knight', name: 'Classic', price: 0, remap: {} },
  { id: 'knight:gold', hero: 'knight', name: 'Gold Paladin', price: 60, remap: { S: 'Y', s: 'y', R: 'B', r: 'b' } },
  { id: 'knight:obsidian', hero: 'knight', name: 'Obsidian', price: 150, remap: { S: 'N', s: 'n', W: 'S', R: 'P', r: 'p' } },
  { id: 'knight:champion', hero: 'knight', name: 'Trial Champion', trials: 1, remap: { S: 'W', s: 'S', R: 'R', B: 'R', b: 'r' } },
  { id: 'mage:classic', hero: 'mage', name: 'Classic', price: 0, remap: {} },
  { id: 'mage:frost', hero: 'mage', name: 'Frost Sage', price: 60, remap: { P: 'B', p: 'b', Y: 'W', O: 'C', o: 'W' } },
  { id: 'mage:ember', hero: 'mage', name: 'Ember Witch', price: 150, remap: { P: 'R', p: 'r', Y: 'O' } },
  { id: 'mage:void', hero: 'mage', name: 'Void Walker', trials: 2, remap: { P: 'N', p: 'n', W: 'V', Y: 'C', O: 'P', o: 'V' } },
  { id: 'ninja:classic', hero: 'ninja', name: 'Classic', price: 0, remap: {} },
  { id: 'ninja:crimson', hero: 'ninja', name: 'Crimson', price: 60, remap: { N: 'R', n: 'r', R: 'Y' } },
  { id: 'ninja:forest', hero: 'ninja', name: 'Forest Shadow', price: 150, remap: { N: 'D', n: 'd', R: 'O' } },
  { id: 'ninja:phantom', hero: 'ninja', name: 'Phantom', trials: 3, remap: { N: 'V', n: 'v', R: 'P' } },
];
