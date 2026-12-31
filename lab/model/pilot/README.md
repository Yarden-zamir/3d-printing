# Unscored pilot

Six independent sessions started before the brief changed. [Initial task](brief.md) · [revealed edit](edit.md). One initial build and one edit allowed up to two attempts each. Last export wall seconds exclude the launcher's own serial gate; session seconds include waiting. These were self-export scripts with different geometry, tessellation, checks and no blinded scores. Part of the pilot predated the shared slots. They establish feasibility, not comparative performance. Do not pool with the functional trials.

| Arm | Family | Base builds / last s | Edit builds / last s | Session s |
|---|---|---:|---:|---:|
| build123d | GPT | 1 / 2.21 | 1 / 2.10 | 58 |
| build123d | Opus | 2 / 30.41 | 2 / 88.12 | 323 |
| SDF + Manifold | GPT | 2 / 1.89 | 2 / 1.86 | 65 |
| SDF + Manifold | Opus | 1 / 2.23 | 1 / 2.67 | 54 |
| Manifold | GPT | 1 / 2.23 | 1 / 1.94 | 56 |
| Manifold | Opus | 1 / 3.49 | 1 / 3.69 | 103 |

The slowest successful process had previously produced a defective head despite an exit code of zero. This led to checking exported solids instead of process exit alone, per-part isolation and explicit cold edits.
