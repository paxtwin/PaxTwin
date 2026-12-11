# Module spec: Staff planning and rostering

Status: planned · id `staff` · interfaces in `packages/modules/staff/src/index.ts`

## Questions it answers

- How many people of each role are needed every 15 minutes of the design day (and of a week), given the
  desks, lanes, gates and buses the simulation opened?
- Which shifts cover that need with the least paid hours, and does a roster built from them respect the rules?
- What does a change in the schedule or in the layout do to staff hours and cost?

## Scope

Roles at a small airport: check-in agents, bag drop attendants, security screeners (with certification),
gate agents, passport control (if the airport plans for the border police), level 2 screeners, make-up loaders,
bus drivers. Planning horizon: a day (design day) and a week or a season (from the schedule).

## Inputs

- **Demand** per role in 15-minute slots: from the terminal module (positions open per unit over time: desks,
  lanes, gates), from sortation and airside when built; or entered by hand.
- **Shift templates** (start, end, break), **roles and skills**, **people** (contract hours, night work,
  unavailability) for rostering.
- **Rules**: EU Working Time Directive 2003/88/EC (11 hours' daily rest, 48 hours' average weekly working time,
  a break when the working day is over 6 hours) and national law and collective agreements; maximum shift
  length; consecutive days; nights in a row.

## Model

1. **Demand curve** from the simulation (a first version of this can be built quickly: the engine already
   records when each unit is open and how many positions are staffed).
2. **Shift generation:** choose how many of each shift template to run so every slot is covered with the fewest
   paid hours (set covering, solved with an integer program; HiGHS compiled to WebAssembly runs in the app and
   on the server; a greedy fallback for instant answers).
3. **Rostering:** assign named people to shifts for the horizon respecting the rules (constraint solver with
   local search), with fairness (nights, weekends) as soft goals.

## Outputs

`Roster`: assignments, uncovered and over-covered slots, rule violations (never silently relaxed), cost per day.
Results section: demand vs coverage chart per role, shift counts, paid hours, cost.

## Links

- Finance: staff cost replaces the per-hour estimate.
- Terminal: "what if" with staff limits (no more than N screeners at once caps open lanes).

## Questions for the airport

Roles and rates; shift patterns in use; collective agreement rules; certification rules for screeners;
whether border police planning is in scope.
