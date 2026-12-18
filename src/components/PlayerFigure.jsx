import { useMemo } from 'react';
import { spriteToBoxShadow, PX, SPRITE_PIXEL_STYLE } from '../engine/sprite';

const _ = null;
const O = '#222';     // eyes
const K = '#1a1a2e'; // shoes

export function hashName(name) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

function pick(hash, shift, options) {
  // Shift zero must not XOR the hash with itself; normalize before modulo.
  const mixed = shift === 0 ? hash : ((hash >> shift) ^ hash) >>> 0;
  return options[(mixed >>> 0) % options.length];
}

const HAIR_COLORS = [
  '#3a2518', '#222', '#6b3a1f', '#c0392b', '#d4850a',  // brown, black, auburn, red, ginger
  '#2c3e50', '#f1c40f', '#e67e22', '#8e6040', '#1a1a1a', // dark blue-black, blonde, orange, light brown, jet black
  '#a0522d', '#daa520', '#555', '#b22222',               // sienna, golden, gray, dark red
];
const SKIN_TONES = ['#f0c8a0', '#e8b888', '#c8a070', '#a07848', '#d4aa78'];
const SHIRT_COLORS = ['#2980b9', '#27ae60', '#8e44ad', '#c0392b', '#2c3e50', '#16a085', '#d35400', '#2ecc71', '#e74c3c', '#1abc9c'];
const PANTS_COLORS = ['#2c3e50', '#34495e', '#1a1a2e', '#3d4d5c', '#4a3d2e'];

// Accessories — each one modifies the grid after base is built
const ACCESSORIES = [
  'glasses', 'headphones', 'cap', 'laptop', 'coffee',
  'backpack', 'scarf', 'hoodie', 'watch', 'beard',
  'phone', 'badge', 'tie', 'pen', 'glasses',
];

function hairColor(h, sk) {
  const hr = pick(h, 0, HAIR_COLORS);
  // P4: if hair luminance is too close to skin, force a high-contrast hair color
  const lum = (hex) => {
    const expanded = hex.length === 4 ? '#' + [...hex.slice(1)].map(c => c + c).join('') : hex;
    const n = parseInt(expanded.slice(1), 16);
    return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
  };
  let hrFinal = hr;
  if (Math.abs(lum(hrFinal) - lum(sk)) < 40) {
    hrFinal = '#3a2518';
  }
  return hrFinal;
}

function generateSprite(name, poseOverride = null) {
  const h = hashName(name);
  const sk = pick(h, 3, SKIN_TONES);
  const hrFinal = hairColor(h, sk);
  const sc = pick(h, 6, SHIRT_COLORS);
  const pc = pick(h, 9, PANTS_COLORS);
  const acc = pick(h, 12, ACCESSORIES);
  // Pose is deterministic-from-name by default; callers can override (e.g.
  // the Crowning Machine swaps the winner to `hips` during the crowning).
  const pose = poseOverride || pick(h, 18, ['neutral', 'hips', 'pockets', 'crossed', 'lean', 'neutral']);
  const haircut = pick(h, 24, [
    'short', 'neat', 'spiky', 'side', 'long', 'curly', 'mohawk', 'buzz', 'parted', 'messy',
  ]);
  const ns = blendColor(sk, '#4a3020', 0.24);

  // Hair rows based on haircut
  let h0, h1, h2;
  switch (haircut) {
    case 'short':
      h0 = [_,_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_,_];
      h1 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'neat':
      h0 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_,_];
      h1 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'spiky':
      h0 = [_,_,_,hrFinal,_,hrFinal,_,hrFinal,_,_,_,_];
      h1 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'side':
      h0 = [_,_,_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h1 = [_,_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'long':
      h0 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h1 = [_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_];
      h2 = [_,_,hrFinal,hrFinal,sk,sk,sk,sk,hrFinal,hrFinal,_,_];
      break;
    case 'curly':
      h0 = [_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h1 = [_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_];
      h2 = [_,_,hrFinal,hrFinal,sk,sk,sk,sk,hrFinal,hrFinal,_,_];
      break;
    case 'mohawk':
      h0 = [_,_,_,_,_,hrFinal,hrFinal,_,_,_,_,_];
      h1 = [_,_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'buzz':
      h0 = [_,_,_,_,_,_,_,_,_,_,_,_];
      h1 = [_,_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'parted':
      h0 = [_,_,_,hrFinal,hrFinal,_,hrFinal,hrFinal,hrFinal,_,_,_];
      h1 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
    case 'messy':
    default:
      h0 = [_,_,hrFinal,_,hrFinal,hrFinal,hrFinal,_,hrFinal,_,_,_];
      h1 = [_,_,_,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,hrFinal,_,_,_];
      h2 = [_,_,_,hrFinal,sk,sk,sk,sk,hrFinal,_,_,_];
      break;
  }

  // Base grid: 12w × 14h
  const grid = [
    h0,                                                   // 0: hair top
    h1,                                                   // 1: hair
    h2,                                                   // 2: forehead
    [_,_,_,sk,O,sk,sk,O,sk,_,_,_],   // 3: eyes
    [_,_,_,sk,sk,sk,ns,sk,sk,_,_,_],  // 4: nose
    [_,_,_,_,sk,sk,sk,sk,_,_,_,_],   // 5: chin
    [_,_,_,sc,sc,sc,sc,sc,sc,_,_,_],  // 6: collar
    [_,_,sc,sc,sc,sc,sc,sc,sc,sc,_,_], // 7: upper body
    [_,_,sc,sk,sc,sc,sc,sc,sk,sc,_,_], // 8: arms
    [_,_,_,sc,sc,sc,sc,sc,sc,_,_,_],  // 9: lower shirt
    [_,_,_,pc,pc,pc,pc,pc,pc,_,_,_],  // 10: pants
    [_,_,_,_,pc,pc,_,pc,pc,_,_,_],   // 11: legs
    [_,_,_,_,K,K,_,_,K,K,_,_],       // 12: shoes
    [_,_,_,K,K,_,_,_,_,K,K,_],       // 13: shoe tips
  ];

  // Apply pose variations
  if (pose === 'hips') {
    // Hands on hips — confident
    grid[8] = [_,_,sk,sc,sc,sc,sc,sc,sc,sk,_,_];
    grid[9] = [_,_,sk,sc,sc,sc,sc,sc,sc,sk,_,_];
  }

  if (pose === 'pockets') {
    // Hands in pockets — casual
    grid[8] = [_,_,sc,sc,sc,sc,sc,sc,sc,sc,_,_];
    grid[9] = [_,_,_,sc,sc,sc,sc,sc,sc,_,_,_];
    grid[10] = [_,_,_,pc,sk,pc,pc,sk,pc,_,_,_];
  }

  if (pose === 'crossed') {
    // Arms crossed
    grid[8] = [_,_,sc,sc,sk,sk,sk,sk,sc,sc,_,_];
    grid[9] = [_,_,_,sc,sk,sc,sc,sk,sc,_,_,_];
  }

  if (pose === 'lean') {
    // Leaning slightly — relaxed upper body
    grid[7] = [_,_,sc,sc,sc,sc,sc,sc,sc,sc,_,_];
    grid[8] = [_,_,sc,sk,sc,sc,sc,sc,sk,sc,_,_];
  }

  // Apply leg stance (independent from upper body pose)
  const stance = pick(h, 21, ['together', 'apart', 'crossed', 'casual', 'wide', 'together']);

  if (stance === 'together') {
    // Feet together — standing straight
    grid[11] = [_,_,_,_,pc,pc,pc,pc,_,_,_,_];
    grid[12] = [_,_,_,_,K,K,K,K,_,_,_,_];
    grid[13] = [_,_,_,K,K,K,K,K,K,_,_,_];
  }

  if (stance === 'apart') {
    // Legs apart — stable stance
    grid[11] = [_,_,_,pc,pc,_,_,pc,pc,_,_,_];
    grid[12] = [_,_,_,K,K,_,_,_,K,K,_,_];
    grid[13] = [_,_,K,K,_,_,_,_,_,K,K,_];
  }

  if (stance === 'crossed') {
    // Legs crossed — casual lean
    grid[11] = [_,_,_,_,pc,pc,pc,pc,_,_,_,_];
    grid[12] = [_,_,_,_,_,K,K,_,_,_,_,_];
    grid[13] = [_,_,_,_,K,K,K,K,_,_,_,_];
  }

  if (stance === 'casual') {
    // One leg slightly forward
    grid[11] = [_,_,_,pc,pc,_,_,pc,pc,_,_,_];
    grid[12] = [_,_,K,K,_,_,_,_,K,K,_,_];
    grid[13] = [_,_,K,K,_,_,_,_,K,K,_,_];
  }

  if (stance === 'wide') {
    // Wide power stance
    grid[11] = [_,_,pc,pc,_,_,_,_,pc,pc,_,_];
    grid[12] = [_,_,K,K,_,_,_,_,_,K,K,_];
    grid[13] = [_,K,K,_,_,_,_,_,_,_,K,K];
  }

  // Apply accessories
  if (acc === 'glasses') {
    const gl = '#4a90d9';
    grid[3] = [_,_,_,sk,gl,O,sk,gl,O,_,_,_];
  }

  if (acc === 'headphones') {
    const hp = '#555';
    grid[0][2] = hp;
    grid[0][9] = hp;
    grid[1][2] = hp;
    grid[1][9] = hp;
    grid[2][2] = hp;
    grid[2][9] = hp;
  }

  if (acc === 'cap') {
    const cp = pick(h, 18, ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6']);
    grid[0] = [_,_,_,cp,cp,cp,cp,cp,cp,_,_,_];
    grid[1] = [_,_,cp,cp,cp,cp,cp,cp,cp,cp,_,_];
    // cap brim
    grid[2] = [_,_,cp,cp,cp,sk,sk,sk,sk,cp,_,_];
  }

  if (acc === 'laptop') {
    const lp = '#777';
    const ls = '#aaddff';
    // laptop in left hand
    grid[8] = [_,lp,lp,sk,sc,sc,sc,sc,sk,sc,_,_];
    grid[9] = [_,ls,lp,sc,sc,sc,sc,sc,sc,_,_,_];
  }

  if (acc === 'coffee') {
    const cf = '#f5f0e0'; // cup
    const cw = '#8b5a2b'; // coffee brown
    // coffee cup in right hand
    grid[7] = [_,_,sc,sc,sc,sc,sc,sc,sc,sc,cf,_];
    grid[8] = [_,_,sc,sk,sc,sc,sc,sc,sk,cf,cw,_];
    grid[9] = [_,_,_,sc,sc,sc,sc,sc,sc,cf,_,_];
  }

  if (acc === 'backpack') {
    const bp = '#e67e22';
    // backpack behind (visible on right side)
    grid[6][9] = bp;
    grid[7][10] = bp;
    grid[8][10] = bp;
    grid[9][10] = bp;
    grid[10][9] = bp;
  }

  if (acc === 'scarf') {
    const sf = pick(h, 20, ['#e74c3c', '#f39c12', '#3498db', '#2ecc71']);
    grid[5] = [_,_,_,_,sf,sf,sf,sf,_,_,_,_];
    grid[6] = [_,_,_,sf,sf,sc,sc,sf,sf,sf,_,_];
  }

  if (acc === 'hoodie') {
    // hoodie over shirt — hood behind head
    const hd = pick(h, 20, ['#555', '#7f8c8d', '#2c3e50', '#8e44ad']);
    grid[0][3] = hd; grid[0][8] = hd;
    grid[1][2] = hd; grid[1][9] = hd;
    grid[6] = [_,_,_,hd,hd,sc,sc,hd,hd,_,_,_];
    grid[7] = [_,_,hd,hd,sc,sc,sc,sc,hd,hd,_,_];
  }

  if (acc === 'watch') {
    // watch on left wrist
    const wt = '#f5c542';
    grid[8][3] = wt;
    grid[9][3] = wt;
  }

  if (acc === 'beard') {
    const bd = pick(h, 20, ['#888', '#666', '#4a3020', '#6b3a1f']);
    grid[5] = [_,_,_,_,bd,bd,bd,bd,_,_,_,_];
    grid[6] = [_,_,_,sc,bd,bd,bd,bd,sc,_,_,_];
  }

  if (acc === 'phone') {
    // phone in right hand
    const ph = '#333';
    const ps = '#5599dd';
    grid[7] = [_,_,sc,sc,sc,sc,sc,sc,sc,sc,ph,_];
    grid[8] = [_,_,sc,sk,sc,sc,sc,sc,sk,ph,ps,_];
    grid[9] = [_,_,_,sc,sc,sc,sc,sc,sc,ph,_,_];
  }

  if (acc === 'badge') {
    // ID badge on chest
    const bg = '#fff';
    const bl = '#3498db';
    grid[7] = [_,_,sc,sc,sc,bg,bl,sc,sc,sc,_,_];
  }

  if (acc === 'tie') {
    // necktie
    const ti = pick(h, 20, ['#c0392b', '#2980b9', '#f39c12', '#8e44ad']);
    grid[6] = [_,_,_,sc,sc,ti,ti,sc,sc,_,_,_];
    grid[7] = [_,_,sc,sc,sc,ti,ti,sc,sc,sc,_,_];
    grid[8] = [_,_,sc,sk,sc,ti,sc,sc,sk,sc,_,_];
    grid[9] = [_,_,_,sc,sc,ti,sc,sc,sc,_,_,_];
  }

  if (acc === 'pen') {
    // pen behind ear + in pocket
    const pn = '#222';
    const pt = '#c0392b';
    grid[1][9] = pn;
    grid[2][9] = pn;
    grid[7] = [_,_,sc,sc,sc,sc,sc,sc,pn,sc,_,_];
    grid[8] = [_,_,sc,sk,sc,sc,sc,sc,sk,pt,_,_];
  }

  return grid;
}

const COLS = 12;
const ROWS = 14;
const SPRITE_W = COLS * PX;
const SPRITE_H = ROWS * PX;

// Subtle two-frame walk cycle matching the PM sprite style: only the
// bottom three rows (pants hem + legs + shoes) change between frames.
// Both frames are intentionally chosen so they don't coincide with ANY
// idle leg stance, guaranteeing every player visibly animates.
function applyWalkFrame(grid, pc, sk, sc, frame) {
  const K = '#1a1a2e';
  if (frame === 0) {
    // Feet split wide with a visible gap
    grid[11] = [_,_,_,pc,pc,_,_,pc,pc,_,_,_];
    grid[12] = [_,_,_,K,_,_,_,_,_,K,_,_];
    grid[13] = [_,_,K,K,_,_,_,_,_,K,K,_];
  } else {
    // Feet lifted close to center, toe line planted
    grid[11] = [_,_,_,_,pc,pc,pc,pc,_,_,_,_];
    grid[12] = [_,_,_,_,_,K,K,_,_,_,_,_];
    grid[13] = [_,_,_,K,K,K,K,K,K,_,_,_];
  }
  return grid;
}

/**
 * Pure helper: compute the final box-shadow string for a given player /
 * pose / walk frame. Exported for tests so we don't have to go through
 * React render + DOM introspection (jsdom strips very long CSS values).
 */
/** Blend two hex colors by ratio (0 = all c1, 1 = all c2) */
function blendColor(c1, c2, ratio) {
  if (!c1 || !c2 || c1 === c2) return c1;
  // Expand 3-digit hex to 6-digit
  const expand = (c) => c.length === 4 ? '#' + c[1]+c[1]+c[2]+c[2]+c[3]+c[3] : c;
  const n1 = parseInt(expand(c1).slice(1), 16);
  const n2 = parseInt(expand(c2).slice(1), 16);
  const r = Math.round(((n1 >> 16) & 255) * (1 - ratio) + ((n2 >> 16) & 255) * ratio);
  const g = Math.round(((n1 >> 8) & 255) * (1 - ratio) + ((n2 >> 8) & 255) * ratio);
  const b = Math.round((n1 & 255) * (1 - ratio) + (n2 & 255) * ratio);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

// One-pixel material clusters, lit from the upper left like PM. Never enlarge
// the silhouette or paint over accessories: only replace matching base colors.
function applyDetails(grid, h, sk) {
  const hr = hairColor(h, sk), sc = pick(h, 6, SHIRT_COLORS), pc = pick(h, 9, PANTS_COLORS);
  const skinShadow = blendColor(sk, '#4a3020', 0.24);
  const skinLight = blendColor(sk, '#fffdf6', 0.16);
  const hairLight = blendColor(hr, '#f0c8a0', 0.25);
  const shirtShade = blendColor(sc, K, 0.28);
  const shirtLight = blendColor(sc, '#fffdf6', 0.18);
  const pantsShade = blendColor(pc, K, 0.35);
  const replace = (y, x, from, to) => { if (grid[y][x] === from) grid[y][x] = to; };
  for (const x of [4, 5]) replace(1, x, hr, hairLight);
  replace(2, 4, sk, skinLight);
  for (const y of [3, 4, 5]) replace(y, y === 5 ? 7 : 8, sk, skinShadow);
  replace(4, 4, sk, skinLight);
  // Collar, cuffs, side seam and shoulder highlight stay attached in all poses.
  for (let y = 6; y <= 9; y++) {
    for (const x of [8, 9]) replace(y, x, sc, shirtShade);
  }
  for (const x of [3, 4]) replace(7, x, sc, shirtLight);
  for (const x of [4, 7]) replace(6, x, sc, '#f5f0e4');
  const outfit = pick(h, 15, ['tee', 'jacket', 'polo']);
  if (outfit === 'jacket') {
    for (let y = 7; y <= 9; y++) replace(y, 5, sc, '#f5f0e4');
    for (const y of [7, 9]) replace(y, 6, sc, '#b8922e');
  } else if (outfit === 'polo') {
    replace(7, 5, sc, '#f5f0e4');
    replace(8, 5, sc, shirtShade);
  } else {
    replace(7, 7, sc, shirtLight); // small chest pocket
  }
  for (const x of [3, 4, 5, 6, 7, 8]) replace(10, x, pc, pantsShade);
  replace(10, 5, pantsShade, '#b8922e'); // belt buckle, same muted gold as PM
  for (const x of [7, 8, 9]) replace(11, x, pc, pantsShade);
  for (let x = 0; x < COLS; x++) replace(12, x, K, '#34495e');
}

/** Apply stress visual modifications to sprite grid */
function applyStress(grid, stressStage, sk) {
  if (stressStage <= 0) return;
  const W = '#fff';
  const sweat = '#74b9ff';

  // Stage 1+: Sweat drop on right side of head
  if (stressStage >= 1 && grid[2]) {
    grid[2][9] = sweat;
  }
  // Stage 2+: Second sweat drop on left side + wider eyes
  if (stressStage >= 2) {
    if (grid[2]) grid[2][2] = sweat;
    // Wider eyes: add white around pupils
    if (grid[3]) {
      grid[3][3] = W; grid[3][5] = W;
      grid[3][6] = W; grid[3][8] = W;
    }
  }
  // Stage 3+: Third sweat drop + speed line hints + skin tint
  if (stressStage >= 3) {
    if (grid[1]) grid[1][10] = sweat;
    // Tint skin toward red
    const tintRatio = stressStage >= 5 ? 0.6 : stressStage >= 4 ? 0.5 : 0.3;
    const skinColors = [sk, blendColor(sk, '#4a3020', 0.24), blendColor(sk, '#fffdf6', 0.16)];
    for (let row = 3; row <= 5; row++) {
      if (!grid[row]) continue;
      for (let col = 0; col < grid[row].length; col++) {
        if (skinColors.includes(grid[row][col])) {
          grid[row][col] = blendColor(grid[row][col], '#ff6b6b', tintRatio);
        }
      }
    }
  }
  // Stage 5: Panic pose (arms up) + fire pixels at feet
  if (stressStage >= 5) {
    const fire1 = '#e74c3c';
    const fire2 = '#e67e22';
    const fire3 = '#f1c40f';
    // Fire under feet
    if (grid[13]) {
      grid[13] = [_,_,fire3,fire1,fire2,fire3,fire2,fire1,fire3,fire2,_,_];
    }
    // Arms raised (panic) — override rows 7-8
    if (grid[7] && grid[8]) {
      const sc = grid[7][2] || grid[7][3] || '#888'; // grab existing shirt color
      grid[7] = [_,sk,sc,sc,sc,sc,sc,sc,sc,sc,sk,_];
      grid[8] = [_,sk,_,sc,sc,sc,sc,sc,sc,_,sk,_];
    }
  }
}

export function computePlayerShadow(
  name,
  { holdingCard = false, fukEyes = false, walkFrame = null, pose = null, stressStage = 0 } = {}
) {
  const h = hashName(name || 'default');
  const sk = pick(h, 3, SKIN_TONES);
  if (fukEyes) {
    const hr = hairColor(h, sk);
    const ns = blendColor(sk, '#4a3020', 0.24);
    const hasGlasses = (h >> 12) % 3 === 0;
    const e4 = hasGlasses ? '#4a90d9' : O;
    const empty = [_,_,_,_,_,_,_,_,_,_,_,_];
    const grid = [
      empty, empty, empty, empty, empty, empty, empty, empty, empty,
      [_,_,_,_,hr,hr,hr,hr,_,_,_,_],
      [_,_,_,hr,hr,hr,hr,hr,hr,_,_,_],
      [_,_,_,hr,sk,sk,sk,sk,hr,_,_,_],
      [_,_,_,sk,e4,sk,sk,e4,sk,_,_,_],
      [_,_,_,sk,sk,sk,ns,sk,sk,_,_,_],
    ];
    return spriteToBoxShadow(grid, PX);
  }

  const grid = generateSprite(name || 'default', pose);

  if (holdingCard) {
    const sc = pick(h, 6, SHIRT_COLORS);
    grid[7] = [_,_,sc,sc,sc,sc,sc,sc,sc,sk,sk,_];
    grid[8] = [_,_,sc,sk,sc,sc,sc,sc,sc,sc,sk,_];
  }

  if (walkFrame === 0 || walkFrame === 1) {
    const pc = pick(h, 9, PANTS_COLORS);
    const sc = pick(h, 6, SHIRT_COLORS);
    applyWalkFrame(grid, pc, sk, sc, walkFrame);
  }

  applyDetails(grid, h, sk);
  if (pose === 'volunteer') {
    const shirt = pick(h, 6, SHIRT_COLORS);
    for (const x of [1, 10]) {
      grid[4][x] = grid[5][x] = sk;
      grid[6][x] = shirt;
      grid[7][x === 1 ? 2 : 9] = shirt;
      grid[8][x === 1 ? 2 : 9] = _;
    }
  }

  // Apply stress effects last so decorative highlights cannot erase sweat/fire.
  if (stressStage > 0) {
    applyStress(grid, stressStage, sk);
  }

  return spriteToBoxShadow(grid, PX);
}

export default function PlayerFigure({ name, holdingCard, fukEyes, walkFrame = null, pose = null, stressStage = 0 }) {
  const shadow = useMemo(
    () => computePlayerShadow(name, { holdingCard, fukEyes, walkFrame, pose, stressStage }),
    [name, holdingCard, fukEyes, walkFrame, pose, stressStage]
  );

  // Exclamation marks above head for stress stages
  const exclamation = stressStage >= 4 ? '!!!' : stressStage >= 2 ? '!!' : stressStage >= 1 ? '!' : null;

  return (
    <div style={{ width: SPRITE_W, height: SPRITE_H, position: 'relative' }}>
      <div style={{ ...SPRITE_PIXEL_STYLE, boxShadow: shadow }} />
      {exclamation && (
        <div style={{
          position: 'absolute',
          top: -14,
          left: '50%',
          transform: 'translateX(-50%)',
          color: '#e74c3c',
          fontSize: stressStage >= 4 ? '0.6rem' : '0.5rem',
          fontFamily: "'Press Start 2P', monospace",
          textShadow: stressStage >= 4 ? '0 0 4px #e74c3c' : 'none',
          animation: stressStage >= 2 ? 'none' : 'exclamationBlink 600ms steps(1, end) infinite',
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}>
          {exclamation}
        </div>
      )}
    </div>
  );
}

export { SPRITE_W, SPRITE_H };
