// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
// Written from scratch in this session. Implements Herbert Kociemba's
// two-phase algorithm with my own code, tables, and search. No code is
// copied from the kit baseline or any external solver library.
//
// Cube model (cubie level, the standard mathematical model):
//   corners URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6 DRB=7
//   edges   UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11
//   move number m = face*3 + power, faces U=0 R=1 F=2 D=3 L=4 B=5,
//   power 0 = quarter turn, 1 = half turn, 2 = counter-quarter.
//   Facelet string is Kociemba order U,R,F,D,L,B, 9 facelets each.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- basic moves: 6 face turns as cubie permutations ----------
// Each entry: cp (where each corner position's cubie comes from),
// co (orientation added), ep, eo. This is the definition of the cube.
const BASIC = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const moveFace = (m) => (m / 3) | 0;

// ---------- cube ----------
// A cube is four flat arrays. applyMove mutates them in place.
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Apply one basic face turn (face 0..5) to cube c, in place.
function applyFace(c, face) {
  const m = BASIC[face];
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; ncp[to] = c.cp[from]; nco[to] = (c.co[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; nep[to] = c.ep[from]; neo[to] = (c.eo[from] + m.eo[to]) % 2; }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}
// Apply move number m (0..17) to cube c, in place.
function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------- facelet string <-> cubie ----------
// Facelet indices: face f occupies 9*f..9*f+8. Corners and edges as in the
// Kociemba net. CORNER_FACELET[i] = the three facelet positions of corner
// position i, in the order of its colour letters. EDGE_FACELET likewise.
const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ---------- coordinates ----------
// twist: corner orientation, base-3 number of the first 7 corners (0..2186)
function twistOf(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function coFromTwist(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
// flip: edge orientation, base-2 number of the first 11 edges (0..2047)
function flipOf(c) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
function eoFromFlip(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f = (f / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}
// slice: combination index of the positions holding the 4 middle-slice edges
// (FR=8, FL=9, BL=10, BR=11). Ranked by the combinatorial number system:
// rank = sum over the 4 sorted positions p_k of C(p_k, k+1).
const CNK = [];
for (let n = 0; n <= 12; n++) { CNK.push([]); for (let k = 0; k <= 4; k++) CNK[n][k] = (k === 0) ? 1 : (n < k ? 0 : (n === k ? 1 : CNK[n - 1][k - 1] + CNK[n - 1][k])); }
function sliceOf(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  let r = 0;
  for (let k = 0; k < 4; k++) r += CNK[pos[k]][k + 1];
  return r;
}
function epFromSlice(s) {
  // Unrank the combination: find the 4 positions, largest first.
  const pos = new Array(4);
  let rem = s;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (CNK[p + 1][k + 1] <= rem) p++;
    pos[k] = p;
    rem -= CNK[p][k + 1];
  }
  // Place slice edges (8..11) at those positions, other edges in order.
  const ep = new Array(12);
  const others = [0, 1, 2, 3, 4, 5, 6, 7];
  let oi = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + pos.indexOf(i);
    else ep[i] = others[oi++];
  }
  return ep;
}
// permutation index (Lehmer code / factoradic), n = length
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permToIndex(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    p[i] = avail.splice(q, 1)[0];
  }
  return p;
}
// phase-2 coordinates (valid inside G1, but defined for any cube):
//   cpIdx: corner permutation (0..40319)
//   epUDIdx: permutation of the 8 U/D edges (positions 0..7 hold edges 0..7) (0..40319)
//   epSliceIdx: permutation of the 4 middle-slice edges within positions 8..11 (0..23)
function cpIdxOf(c) { return permToIndex(c.cp); }
function epUDIdxOf(c) { return permToIndex(c.ep.slice(0, 8)); }
function epSliceIdxOf(c) { return permToIndex(c.ep.slice(8, 12).map((e) => e - 8)); }

// ---------- move tables (generated by applying moves to coordinates) ----------
// twistMove[t][m], flipMove[f][m], sliceMove[s][m] for all 18 moves.
function buildCoordMoveTables() {
  const twistMove = new Array(2187), flipMove = new Array(2048), sliceMove = new Array(495);
  for (let t = 0; t < 2187; t++) {
    const row = new Array(18);
    for (let m = 0; m < 18; m++) {
      const c = solvedCube(); c.co = coFromTwist(t); applyMove(c, m); row[m] = twistOf(c);
    }
    twistMove[t] = row;
  }
  for (let f = 0; f < 2048; f++) {
    const row = new Array(18);
    for (let m = 0; m < 18; m++) {
      const c = solvedCube(); c.eo = eoFromFlip(f); applyMove(c, m); row[m] = flipOf(c);
    }
    flipMove[f] = row;
  }
  for (let s = 0; s < 495; s++) {
    const row = new Array(18);
    for (let m = 0; m < 18; m++) {
      const c = solvedCube(); c.ep = epFromSlice(s); applyMove(c, m); row[m] = sliceOf(c);
    }
    sliceMove[s] = row;
  }
  return { twistMove, flipMove, sliceMove };
}
// Phase-2 move tables for the 10 moves U,U2,U',D,D2,D',R2,L2,F2,B2.
// Move numbers in the 18-move set: U=0,1,2 D=9,10,11 R2=4 L2=13 F2=7 B2=16.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
function buildP2MoveTables() {
  const cpMove = new Array(40320), epUDMove = new Array(40320), epSliceMove = new Array(24);
  for (let i = 0; i < 40320; i++) {
    const cpRow = new Array(10), epRow = new Array(10);
    for (let k = 0; k < 10; k++) {
      const c = solvedCube(); c.cp = indexToPerm(i, 8); applyMove(c, P2_MOVES[k]); cpRow[k] = cpIdxOf(c);
      const d = solvedCube(); d.ep = indexToPerm(i, 8).concat([8, 9, 10, 11]); applyMove(d, P2_MOVES[k]); epRow[k] = epUDIdxOf(d);
    }
    cpMove[i] = cpRow; epUDMove[i] = epRow;
  }
  for (let i = 0; i < 24; i++) {
    const row = new Array(10);
    for (let k = 0; k < 10; k++) {
      const c = solvedCube(); c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(indexToPerm(i, 4).map((e) => e + 8)); applyMove(c, P2_MOVES[k]); row[k] = epSliceIdxOf(c);
    }
    epSliceMove[i] = row;
  }
  return { cpMove, epUDMove, epSliceMove };
}

// ---------- search ----------
// Generic BFS over a coordinate space with a move table and a start index.
// Returns an Int8Array of depths (-1 = unreached).
function bfsPrune(size, moveTable, start, nMoves) {
  const depth = new Int8Array(size).fill(-1);
  depth[start] = 0;
  let frontier = [start];
  let d = 0;
  while (frontier.length) {
    d++;
    const next = [];
    for (const s of frontier) {
      const row = moveTable[s];
      for (let m = 0; m < nMoves; m++) {
        const ns = row[m];
        if (depth[ns] === -1) { depth[ns] = d; next.push(ns); }
      }
    }
    frontier = next;
  }
  return depth;
}

// Global tables (built once at startup).
let T = null;
let nodes = 0;
let NODE_LIMIT = 1e12;
let stopSearch = false;

function oppFace(f) { return f < 3 ? f + 3 : f - 3; }
function p1Heuristic(tw, fl, sl) {
  const a = T.pruneFS[fl * 495 + sl];
  const b = T.pruneTS[tw * 495 + sl];
  return a > b ? a : b;
}
function p2Heuristic(cp, eu, es) {
  let h = T.cpPrune[cp];
  const a = T.epUDPrune[eu]; if (a > h) h = a;
  const b = T.epSlicePrune[es]; if (b > h) h = b;
  return h;
}

// Phase-2 DFS. Finds a sequence (as P2 move indices 0..9) to (0,0,0) within
// maxDepth2. On success sets SOL2 and returns true.
let SOL2 = null;
function dfsP2(cp, eu, es, depth, maxDepth2, prevFace, path2) {
  if (stopSearch) return false;
  if (++nodes > NODE_LIMIT) { stopSearch = true; return false; }
  if (p2Heuristic(cp, eu, es) > maxDepth2 - depth) return false;
  if (cp === 0 && eu === 0 && es === 0) { SOL2 = path2.slice(); return true; }
  if (depth === maxDepth2) return false;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k];
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face === oppFace(prevFace) && face < prevFace) continue;
    path2.push(k);
    if (dfsP2(T.cpMove[cp][k], T.epUDMove[eu][k], T.epSliceMove[es][k], depth + 1, maxDepth2, face, path2)) return true;
    path2.pop();
    if (stopSearch) return false;
  }
  return false;
}

// Phase-1 DFS. Searches for a sequence of exactly targetDepth moves reaching
// G1; for each one found, runs phase 2 with maxDepth2. On a full solution
// sets SOL (the combined move numbers) and returns true.
let SOL = null;
function dfsP1(tw, fl, sl, depth, targetDepth, prevFace, path, origCube, maxDepth2) {
  if (stopSearch) return false;
  if (++nodes > NODE_LIMIT) { stopSearch = true; return false; }
  if (p1Heuristic(tw, fl, sl) > targetDepth - depth) return false;
  if (depth === targetDepth) {
    if (tw === 0 && fl === 0 && sl === T.SOLVED_SLICE) {
      const c = cloneCube(origCube);
      for (const m of path) applyMove(c, m);
      const cp = cpIdxOf(c), eu = epUDIdxOf(c), es = epSliceIdxOf(c);
      SOL2 = null;
      if (dfsP2(cp, eu, es, 0, maxDepth2, -1, [])) {
        SOL = path.concat(SOL2.map((k) => P2_MOVES[k]));
        return true;
      }
    }
    return false;
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face === oppFace(prevFace) && face < prevFace) continue;
    path.push(m);
    if (dfsP1(T.twistMove[tw][m], T.flipMove[fl][m], T.sliceMove[sl][m], depth + 1, targetDepth, face, path, origCube, maxDepth2)) return true;
    path.pop();
    if (stopSearch) return false;
  }
  return false;
}

// Two-phase search: first solution of length <= maxLen, or null.
// Iterates phase-1 depth from its lower bound upward.
function twoPhaseFirst(cube, maxLen, nodeLimit) {
  nodes = 0; NODE_LIMIT = nodeLimit; stopSearch = false; SOL = null;
  const tw0 = twistOf(cube), fl0 = flipOf(cube), sl0 = sliceOf(cube);
  const h1 = p1Heuristic(tw0, fl0, sl0);
  for (let d1 = h1; d1 <= maxLen; d1++) {
    if (dfsP1(tw0, fl0, sl0, 0, d1, -1, [], cube, maxLen - d1)) return SOL;
    if (stopSearch) break;
  }
  return null;
}

// Solve one cube: get a solution, then try shorter lengths.
// Fully deterministic: every decision is by node count, never by wall clock,
// so two runs produce byte-identical output.
function solveCube(cube) {
  let best = twoPhaseFirst(cube, 22, 20_000_000);
  if (!best) best = twoPhaseFirst(cube, 24, 20_000_000);
  if (!best) return null;
  let bestLen = best.length;
  let L = bestLen - 1;
  let attempts = 0;
  while (L >= 13 && attempts < 6) {
    const sol = twoPhaseFirst(cube, L, 50_000_000);
    attempts++;
    if (sol) { best = sol; bestLen = L; L--; }
    else break;
  }
  return best;
}

// ---------- driver ----------
// Input dir (MAKEFUN_INPUT_DIR or /input), output dir (MAKEFUN_OUTPUT_DIR or
// /output). Reads each <id>/cube.txt, writes <id>/solution.txt.
// Budget: 60s wall for the whole set. Tables are built once, then each cube
// gets a share of the remaining time.
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  const cubes = [];
  for (const id of ids) {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const c = cubeFromFacelets(s);
    if (c === null) throw new Error(`${id}/cube.txt names no cube`);
    cubes.push({ id, cube: c });
  }
  // Build tables.
  const coordTables = buildCoordMoveTables();
  const p1 = buildP1Prune(coordTables.flipMove, coordTables.twistMove, coordTables.sliceMove);
  const p2Tables = buildP2MoveTables();
  const p2 = buildP2Prune(p2Tables.cpMove, p2Tables.epUDMove, p2Tables.epSliceMove);
  T = {
    twistMove: coordTables.twistMove, flipMove: coordTables.flipMove, sliceMove: coordTables.sliceMove,
    cpMove: p2Tables.cpMove, epUDMove: p2Tables.epUDMove, epSliceMove: p2Tables.epSliceMove,
    pruneFS: p1.pruneFS, pruneTS: p1.pruneTS, SOLVED_SLICE: p1.SOLVED_SLICE,
    cpPrune: p2.cpPrune, epUDPrune: p2.epUDPrune, epSlicePrune: p2.epSlicePrune,
  };
  // Solve each cube. Deterministic: node-count budgets only, no wall-clock
  // decisions, so two runs produce byte-identical output.
  for (let i = 0; i < cubes.length; i++) {
    const { id, cube } = cubes[i];
    const sol = solveCube(cube);
    const moves = sol ?? [];
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

main();

// Phase-1 combined pruning tables: (flip,slice) and (twist,slice).
// Index = flip*495+slice / twist*495+slice. BFS from the solved pair.
// Frontiers are flat arrays of combined indices for speed.
function buildP1Prune(flipMove, twistMove, sliceMove) {
  const SOLVED_SLICE = sliceOf(solvedCube());
  const sizeFS = 2048 * 495, sizeTS = 2187 * 495;
  const pruneFS = new Int8Array(sizeFS).fill(-1);
  const pruneTS = new Int8Array(sizeTS).fill(-1);
  pruneFS[0 * 495 + SOLVED_SLICE] = 0;
  pruneTS[0 * 495 + SOLVED_SLICE] = 0;
  let frontierFS = [0 * 495 + SOLVED_SLICE];
  let frontierTS = [0 * 495 + SOLVED_SLICE];
  let d = 0;
  while (frontierFS.length || frontierTS.length) {
    d++;
    const nextFS = [];
    for (let i = 0; i < frontierFS.length; i++) {
      const idx = frontierFS[i];
      const f = (idx / 495) | 0, s = idx % 495;
      const fRow = flipMove[f], sRow = sliceMove[s];
      for (let m = 0; m < 18; m++) {
        const nidx = fRow[m] * 495 + sRow[m];
        if (pruneFS[nidx] === -1) { pruneFS[nidx] = d; nextFS.push(nidx); }
      }
    }
    frontierFS = nextFS;
    const nextTS = [];
    for (let i = 0; i < frontierTS.length; i++) {
      const idx = frontierTS[i];
      const t = (idx / 495) | 0, s = idx % 495;
      const tRow = twistMove[t], sRow = sliceMove[s];
      for (let m = 0; m < 18; m++) {
        const nidx = tRow[m] * 495 + sRow[m];
        if (pruneTS[nidx] === -1) { pruneTS[nidx] = d; nextTS.push(nidx); }
      }
    }
    frontierTS = nextTS;
  }
  return { pruneFS, pruneTS, SOLVED_SLICE };
}
// Phase-2 pruning tables: single-coordinate BFS depths with the 10 moves.
function buildP2Prune(cpMove, epUDMove, epSliceMove) {
  const cpPrune = bfsPrune(40320, cpMove, 0, 10);
  const epUDPrune = bfsPrune(40320, epUDMove, 0, 10);
  const epSlicePrune = bfsPrune(24, epSliceMove, 0, 10);
  return { cpPrune, epUDPrune, epSlicePrune };
}
