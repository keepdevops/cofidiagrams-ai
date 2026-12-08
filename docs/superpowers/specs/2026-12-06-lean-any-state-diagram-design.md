# Lean export for any new state diagram — design (short)

Date: 2026-12-06 · Size: small change (one new module + parser/test updates + a compose tweak)

## Intent
"Get Lean to work on any new state diagrams." Today only *flat* state diagrams
export and prove; anything a user naturally draws beyond that is rejected, and on
the host dev editor (:5180) Check with Lean can't reach the checker at all.

Reproduced 2026-12-06 (scratch repro, both stacks): flat PlantUML + flat Mermaid
✅ on :8088; rejected: composite `state X {`, concurrent `--`, `<<choice>>`,
hyphenated names (`idle-state`); :5180 check → 502 (checker only inside Docker).

## Goals
- Composite (nested, any depth) states export and prove — PlantUML and Mermaid.
- Concurrent regions (`--` / `||`) export and prove.
- `<<choice>>`, `<<fork>>`, `<<join>>`, `<<start>>`/`<<end>>` pseudo-states.
- State names with `-` and other punctuation (quoted names already work).
- Check with Lean works from the host editor (:5180).

## Non-goals
- History states `[H]` / `[H*]`: stay a loud, line-numbered rejection (user's choice).
- Entry/exit actions, guards as logic (guards remain documentation comments).
- Changing the Lean emitter's theorem layout or the UI.

## Anti-goals (fail even if it "works")
- Silently dropping or inventing a transition — the proof would be meaningless.
- Losing source line numbers: warnings, property errors and suggested fixes must
  still point at the user's own line.
- Unbounded state blow-up hanging the bridge or Lean.

## Approaches considered
1. **Flatten to the existing flat machine (picked).** Parser builds a small
   hierarchy; a new `flatten.py` lowers it to today's `StateMachine` using UML
   semantics; emitter/properties/fixes untouched. Lowest risk, reuses every proof.
2. Hierarchical Lean model (nested inductives, region products in Lean). Faithful
   structure in the output, but rewrites the emitter, witnesses and fixes.
3. Ask the LLM to flatten. Unverifiable and non-deterministic — rejected.

## Semantics (UML, as flattened)
- **Composite** `C { … }`: entering `C` = entering its inner `[*]` target
  (recursively). A labeled transition *from* `C` applies from every leaf inside
  `C`, except leaves that already handle that event themselves (UML: the inner
  transition takes priority). An inner `X --> [*]` means "C completed": each
  *unlabeled* transition leaving `C` fires from those `X` leaves only. Leaves are
  named `C_Inner` (display label `C / Inner`).
- **Concurrent** regions in `C`: leaf states are tuples, named `C_A_X`; an event
  moves every region that has a transition on it, others stay. Size cap (e.g.
  256 product states) → `UnsupportedDiagram` naming the composite's line.
- **Choice**: kept as a transient state `check` with one `tau` (or labeled)
  transition per branch; guard text stays in the Lean comment.
- **Fork/join**: fork enters all target regions at once; join fires when all its
  sources are active (product state), lowered to transitions on product states.
- Every lowered transition keeps the *source* line it came from.
- Refused, because lowering would drop them (added 2026-12-07): a condition on an
  arrow out of a fork or into a join, and an event on an arrow out of a join.

## Decided by the user
- Concurrency supported; history rejected (2026-12-06).

## Builder's calls (flag in review)
- Naming scheme `Parent_Child`, cap value, choice-as-transient-state.
- `lean-goal` / `' property:` naming a composite → error listing its leaf states
  (explicit, no guessing).
- Host checker: publish lean on `127.0.0.1:8780` in a dev-only compose override
  (`docker-compose.dev.yml`), not the base file — the air-gap overlay must stay
  unpublished. `start.sh` / `docker-up.sh --lean` pick it up.
- Files stay ≤300 LOC: hierarchy parsing in `parse_state.py`, lowering in new
  `flatten.py`, tests in `test_flatten.py`.

## Verification
- Unit tests per construct (composite, nested composite, concurrent, choice,
  fork/join, hyphen names, cap, history still rejected, line numbers preserved).
- Real Lean compile (existing `test_lean_compiles.py` pattern) for each sample.
- Existing suite + `scripts/lean-smoke.py` still green; the scratch repro all ✅
  on both :8088 and :5180.
