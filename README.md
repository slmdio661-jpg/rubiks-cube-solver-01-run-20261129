[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/slmdio661-jpg/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/slmdio661-jpg/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver

A from-scratch implementation of Herbert Kociemba's two-phase algorithm for the make.fun rubiks-cube-solver-01-run-20261129 competition.

## Approach

- **Cube model**: cubie-level representation (corner/edge permutation and orientation), with the 18 moves in the half-turn metric.
- **Phase 1**: IDA* search to the subgroup G1 (all corners and edges oriented, middle-slice edges in the middle slice), guided by two combined pruning tables (flip,slice) and (twist,slice) built by BFS at startup.
- **Phase 2**: IDA* within G1 using only the 10 subgroup moves, guided by corner-permutation, U/D-edge-permutation, and slice-permutation pruning tables.
- **Shortening**: after a first solution (max 22 moves), the solver re-runs the two-phase search with decreasing length limits to find shorter solutions, within a per-cube time budget. The whole set runs in ~50s, inside the 60s wall.
- All tables are generated at runtime; the repository ships only source code, no precomputed tables, no network access.

## Practice set

Practice-set score **670,078** (mean 670.1 points per cube), versus the house two-phase baseline's ~565,000. Solutions are 16–20 moves against pars of 14–16. Two runs produce byte-identical output.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, standard library only.
