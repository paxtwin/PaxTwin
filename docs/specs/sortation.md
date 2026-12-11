# Module spec: Baggage sortation (BHS)

Status: planned · id `sortation` · interfaces in `packages/modules/sortation/src/index.ts`

## Questions it answers

- Do all checked bags reach their make-up position before it closes, on the design day and on a bad day
  (screening machine down, high alarm rate)?
- How many bags wait at each point (conveyor, level 2/3, early bag store) and when?
- What changes if a desk row, an EDS machine, a make-up carousel or the early bag store is added or removed?

## Scope for a small airport

One or two induction lines from the check-in desks and bag drops, merge, hold-baggage screening in levels
(level 1 automatic EDS, level 2 image review by an operator, level 3 search with the passenger's bag opened
or reconciled), manual coding for unreadable tags, an optional early bag store, make-up laterals or carousels
where bags are loaded into carts or ULDs, a rejects line. Transfer bags are out of scope at first.

## Inputs

- **Network** (`nodes`, `edges`): drawn on the plan like walls, with conveyor length and speed; nodes for induct
  (linked to desks and bag drops), merge, divert, EDS (throughput, alarm rate), level 2 stations (operators, seconds
  per image), level 3 (seconds per search), manual coding, early bag store (capacity), make-up (positions),
  rejects.
- **Make-up rules**: per flight or airline, which position and when it opens and closes (minutes before STD).
- **Bag drops** from the terminal module: the engine already knows when each party's bags are tagged and
  dropped; it will emit `terminal:bag-dropped` (time, flight, unit, number of bags).
- Screening standard and rates agreed with the security manager (EU aviation security rules,
  Regulation (EU) 2015/1998); tag read rate.

## Model

Discrete-event, one record per bag: travel time on each edge from length and speed, queues where capacity is
limited (merge slots, EDS throughput, level 2 operators, level 3 searches), routing by make-up rule and by
screening result, early bag store when make-up is not yet open. Deterministic for the seed. Runs after the
terminal model for the same day (it needs the bag drops), or alongside it with the event stream.

## Outputs

`SortationResults`: bags, late bags (after make-up close), time from drop to make-up (mean, 95 %, max), EDS
utilisation and alarms, early bag store peak, peak bags per make-up position. Results section with a chart of bags
in the system over the day and a table per make-up position; plan overlay with conveyor occupancy.

## Links

- Finance: EDS and conveyor running cost, staff for level 2/3 and make-up.
- Staff: level 2 operators and make-up loaders per 15 minutes.
- Airside: late bags per flight (possible departure delay).

## Build plan

1. Network editor on the plan (reuse the wall/path drawing tools), node cards, validation (every induct reaches
   every make-up). 2. Bag-drop events from the engine. 3. Discrete-event model and results. 4. Failure scenarios
   (EDS down for N minutes). 5. Technical drawing layer for conveyors.

## Questions for the airport

Current BHS layout and conveyor speeds; EDS make and rated throughput; alarm and level-3 rates; make-up open and
close times per handler; early bag store (yes/no); tag read rate.
