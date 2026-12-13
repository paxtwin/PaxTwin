# RiMEA verification tests

Version 5.12.0, commit 5993a9d, 2026-12-13. Run with `npm run rimea`.

RiMEA (Richtlinie für Mikroskopische Entfluchtungsanalysen, *Guideline for Microscopic Evacuation Analysis*, RiMEA e.V.) lists standard tests that a pedestrian simulator should pass. These are the ones that apply to this simulator's walking model, built as described in the guideline and its published test reports; where the guideline leaves a size open the layout used is stated in `tools/rimea.js`. They check the walking model, not the airport processes (check-in, security, boarding), which are calibrated against measured data instead.

| Test | What | Pass if | Result | |
|---|---|---|---|---|
| T1 | Walking speed in a corridor | 40 m at 1.33 m/s in 26–34 s | 31 s | ✅ pass |
| T2 | Walking speed on stairs, up | 10 m along the stairs at 1.33 m/s in 10.84–14.17 s | 12.5 s | ✅ pass |
| T3 | Walking speed on stairs, down | 10 m along the stairs at 1.33 m/s in 7.22–9.44 s | 8.8 s | ✅ pass |
| T4 | Fundamental diagram | speed falls as the crowd gets denser; and (our check) within 0.2 m/s of Weidmann's curve at the density measured, up to 4 people/m² | set 0.5/m², measured 0.5/m²: 1.20 m/s (Weidmann 1.29); set 1/m², measured 1.0/m²: 0.94 m/s (Weidmann 1.05); set 2/m², measured 1.4/m²: 0.76 m/s (Weidmann 0.84); set 3/m², measured 1.9/m²: 0.59 m/s (Weidmann 0.63); set 4/m², measured 2.7/m²: 0.35 m/s (Weidmann 0.40); set 5/m², measured 3.2/m²: 0.28 m/s (Weidmann 0.29) | ✅ pass |
| T5 | Reaction times | – | not run: evacuation alarms and reaction times are not part of the model (passengers react to boarding calls instead) | – not run |
| T6 | Round a corner | 20 people turn the corner without passing through the walls | 0 positions inside a wall (largest overlap 0.00 m); all out after 24 s | ✅ pass |
| T7 | Walking speeds of the population | speeds within the guideline table: 0.46 (reduced mobility) to 1.61 m/s | 1943 parties: 0.82–1.44 m/s, mean 1.22 | ✅ pass |
| T8 | Parameter analysis | – | not run: a sensitivity study rather than a pass/fail test; repeat runs give the spread of results | – not run |
| T9 | Leaving a large room (four exits, then two) | time with four exits ÷ time with two between 0.4 and 0.6; and (our check) no more than 2 people per second per metre of door | 1000 people: 173 s with four exits, 387 s with two, ratio 0.45; 1.4 people/s per metre of door | ✅ pass |
| T10 | Assigned exit routes | – | not run: people choose their own exit (the nearest, or a quicker one when theirs is jammed); assigning each person an exit is not part of the model | – not run |
| T11 | Choice of exit | exit 1 used more than exit 2, and exit 2 by at least 20 % | exit 1: 671, exit 2: 329 (33 %) | ✅ pass |
| T12 | Effect of a bottleneck | crowding before the bottleneck (room 1), not after it (room 2); and (our check) a crowd never denser than 6.5 people/m² over 2 m × 2 m, the most people fit standing 0.42 m apart | highest density: room 1 8 people/m² in a 1 m square, 6.0 over 2 m; room 2 0 people/m² | ✅ pass |
| T13 | Jam in front of stairs | more than 3 people/m² at the room exit and in front of the stairs; and (our check) a crowd never denser than 6.5 people/m² over 2 m × 2 m | highest density in a 1 m square: room exit 5, in front of the stairs 7 people/m²; over 2 m: 3.0 and 5.0 | ✅ pass |
| T14 | Route choice over two floors | the route taken is written down (the guideline asks for no particular route); and (our check) the person gets out | took 48 s, round the end of the wall on the upper floor. The model takes the quickest way by its flow fields; on the floor of the exit it does not consider leaving the floor and coming back | ✅ pass |
| T15 | A large crowd round a corner | 300 people turn the corner without passing through the walls and all get out; and (our check) never more than 6.25 people/m² | 0 positions inside a wall; all out after 143 s; highest density 6 people/m² | ✅ pass |

Passed 12 of 12 tests run; 3 not run.
