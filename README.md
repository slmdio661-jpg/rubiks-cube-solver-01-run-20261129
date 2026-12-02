# Rubik's Cube Solver — rubiks-cube-solver-01-run-20261129

Deterministic Rubik's cube solver for the make.fun competition. Single file, no dependencies, no network, no wall-clock, no randomness.

## Score

Practice instance (drand round 34353514): **843,270** — 10/10 solved, 812.5–908.7 per cube. Baseline two-phase 1.0.0 scores 564,967. Ranked yes, prize yes. Two runs byte-identical, 21.4 s / 20.4 s of the 60 s wall.

## Method

Kociemba two-phase with an exact-search finish:

- **Cubie model** — corner/edge permutation + orientation, built from 3D geometry (no hardcoded tables).
- **Phase 1** — SliceTwistFlip pruning table (BFS to depth 8, symmetry classes) drives the cube into G1 (edges oriented, middle slice home).
- **Phase 2** — corner/edge/slice permutation tables with paired distances, IDA* to the shortest G1 solution.
- **CornerTable** — complete corner distances (permutation representatives + orientation, 48 symmetries).
- **ShortWords + ExactSearch** — meet-in-the-middle exact search over short move words, finds near-optimal solutions for the hard cubes.
- **TailClasses + deepImprove** — left-coset tail classes improve long solutions.
- **shortenWindows** — exact re-search of sliding windows to squeeze out extra moves.
- **Determinism** — every search budget is a node count, never a clock. Two runs produce byte-identical output.

## Files

- `main.ts` — the solver (Node 22, stdlib only)
- `LICENSE` — MIT

## Run

```
node main.ts   # reads /input/i001..i010/cube.txt, writes /output/iXXX/solution.txt
```

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/slmdio661-jpg/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/slmdio661-jpg/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
