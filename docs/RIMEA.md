# RiMEA verification tests

Version 5.7.0, 2026-12-12. Run with `npm run rimea`.

RiMEA (Richtlinie für Mikroskopische Entfluchtungsanalysen, *Guideline for Microscopic Evacuation Analysis*, RiMEA e.V.) lists standard tests that a pedestrian simulator should pass. These are the ones that apply to this simulator's walking model, built as described in the guideline and its published test reports; where the guideline leaves a size open the layout used is stated in `tools/rimea.js`. They check the walking model, not the airport processes (check-in, security, boarding), which are calibrated against measured data instead.

| Test | What | Pass if | Result | |
|---|---|---|---|---|
| T1 | Walking speed in a corridor | 40 m at 1.33 m/s in 26–34 s | 31 s | ✅ pass |
| T2 | Walking speed on stairs, up | 10 m along the stairs at 1.33 m/s in 10.84–14.17 s | 12.5 s | ✅ pass |
| T3 | Walking speed on stairs, down | 10 m along the stairs at 1.33 m/s in 7.22–9.44 s | 8.8 s | ✅ pass |
| T4 | Fundamental diagram | – | not run: needs a ring corridor where people walk round for ever; the simulator has no such endless corridor yet | – not run |
| T5 | Reaction times | – | not run: evacuation alarms and reaction times are not part of the model (passengers react to boarding calls instead) | – not run |
| T6 | Round a corner | 20 people turn the corner without passing through the walls | 0 positions inside a wall (largest overlap 0.00 m); all out after 20 s | ✅ pass |
| T7 | Walking speeds of the population | speeds within the guideline table: 0.46 (reduced mobility) to 1.61 m/s | 1943 parties: 0.82–1.44 m/s, mean 1.22 | ✅ pass |
| T8 | Parameter analysis | – | not run: a sensitivity study rather than a pass/fail test; repeat runs give the spread of results | – not run |
| T9 | Leaving a large room (four exits, then two) | time with four exits ÷ time with two between 0.4 and 0.6; and (our check) no more than 2 people per second per metre of door | 1000 people: 35 s with four exits, 42 s with two, ratio 0.83; 7.1 people/s per metre of door | ❌ fail |
| T10 | Assigned exit routes | – | not run: people go to the nearest exit; assigning each person an exit is not part of the model | – not run |
| T11 | Choice of exit | exit 1 used more than exit 2, and exit 2 by at least 20 % | exit 1: 1000, exit 2: 0 (0 %) | ❌ fail |
| T12 | Effect of a bottleneck | crowding before the bottleneck (room 1), not after it (room 2); and (our check) never more than 6.25 people/m², where real crowds stop | highest density: room 1 13 people/m², room 2 0 people/m² | ❌ fail |
| T13 | Jam in front of stairs | more than 3 people/m² at the room exit and in front of the stairs; and (our check) never more than 6.25 | highest density: room exit 6, in front of the stairs 13 people/m² | ❌ fail |
| T14 | Route choice over two floors | – | not run: not built yet | – not run |
| T15 | A large crowd round a corner | – | not run: not built yet | – not run |

Passed 5 of 9 tests run; 6 not run.
