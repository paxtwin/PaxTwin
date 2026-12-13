# UX: one app, several modules

Status: agreed direction (2026-12-12) · applies to every module (Flow, Roster, Baggage)

PaxTwin's edge over the large vendors is that an operations manager gets a useful answer without training or a
consultant. Every module added must keep that true. This page says how.

## The idea: one airport, one day, several lenses

Modules are not separate apps. They are lenses on the same airport: one scenario file, one flight schedule, one
clock. A user never exports from one module to import into another.

- **Flow** (today's simulator): the building and the passengers.
- **Roster**: the people who staff it.
- **Baggage** (later, only if airports ask): the bags under it.

## Ten rules

1. **A module adds one workspace, nothing more.** The top-bar switch grows from `Design | Simulate` to
   `Design | Simulate | Staff` (and later `Baggage`). Each workspace keeps the same layout as today: inputs on
   the left, the airport in the middle, answers on the right. People learn the layout once.
2. **Nobody sees what they don't have.** A free user sees exactly today's app: no locked tabs, no greyed
   buttons, no upsell. Modules that exist but are not active are listed only under File → Modules…
3. **One clock for everything.** The time scrubber and the yellow clock are global. Scrub to 06:30 and every
   workspace shows 06:30: the queue on the plan, who is on shift, which lanes are open.
4. **A bare start screen.** No questions, no feature tour, no module cards. Only: the logo, *Open airport*
   (primary), *Try the sample airport* (a link), the recent files (name, the workspace it was last open in, when),
   and one line "Decision support only, not for safety-critical decisions." A recent file opens in the workspace
   it was left in. Help for first-time users lives inside the workspaces (empty states, the sample airport), not
   on the start screen. (Decided 2026-12-12 after a mockup with questions felt bloated.)
5. **One main action per workspace**, always in the same place, as the primary (ink) button:
   Design → *Check layout*, Simulate → *Run the day*, Staff → *Build shifts*, then *Test roster*.
6. **Problems are the common language.** Every module reports into the same Problems list, in the same form:
   what, where, when, how bad, what to try, with a picture. A roster gap reads like a queue problem:
   "Security, 05:30–06:15: two screeners short; queue reaches 19 min. Add one early shift."
   Clicking a problem jumps to its time and place in the right workspace.
7. **Link, don't duplicate.** In Staff, a gap in the coverage chart opens Simulate at that time with the queue in
   view. In Simulate, a queue problem offers "See staffing at 06:00". No screen repeats another's data.
8. **The closed loop is one button.** *Test roster* runs the day with the roster's staff as limits (no more lanes
   open than screeners on shift) and compares it with the plan, using the existing baseline comparison: same
   key figures, arrows and words.
9. **Works in a minute.** The sample airport ships with a sample schedule, staff and roster, so every module
   gives a first answer without setup. Every input has a sensible default; experts change it, others don't
   have to. Long runs show progress and partial results.
10. **Same parts, same words, everywhere.** Every module uses the design system's components and wording
    rules: plain words, status always as a word plus a colour, yellow only for the clock, the logo and the
    workspace switch.

## Screens (mockup 2026-12-12)

A clickable mockup of these three screens is in paxtwin/internal, `design/mockups/` (`start.html`, `staff.html`,
`simulate.html`, each with a screenshot); the figures in it are sample data. Where the mockup and this page
disagree, this page wins. What it settles:

**Start screen.** A single column about 480 px wide, centred in the window, with the items from rule 4 and
nothing else. No top bar.

**Top bar, every workspace** (one row, left to right): logo (back to the start screen); the workspace switch
`Design | Simulate | Staff` with the active one in yellow; the yellow clock; the time bar 04:00–23:59; what is
being looked at in plain words ("Mon 7 July · forecast · with the week 28 roster"); then the workspace's
buttons, the main action last as the ink button.

**Staff** (Roster stage 1–4):
- Left: tabs Need, Shifts, People, Rules. Need holds the roles to plan (tick boxes), minimum on duty, safety
  margin and the wait target. A one-line note says the need comes from simulating each day.
- Middle: the week as seven day buttons, each with a status word (*Act: 2 gaps*, *Watch: 1 gap*, *Holds*) in
  its colour; the chosen day's coverage chart per 15 minutes (needed as grey bars, on shift as a dark line,
  short slots shaded red, with a legend); below it the day's shifts (name, hours, people).
- Right: *This week at a glance* (days that hold, gaps to fix), then *What to look at*: problem cards from
  the shared Problems list (rule 6), each with a link into Simulate at that time.
- Buttons: *Build shifts* (secondary), *Test roster* (main).

**Simulate with a roster tested** (rule 8):
- Left: the existing tabs (Schedule, Passengers, Operations). Operations has a choice: staff *as planned*
  (lanes open as the queue needs) or *limited by the roster* (a lane opens only when its staff are on shift).
- Middle: the airport at the clock's time; closed lanes say why ("Closed · nobody on shift"); the queue
  carries its wait and length in words.
- Right: *Roster against the plan*, a small table (plan, roster) using the baseline comparison: security wait
  (95 of 100 under), lanes open at the clock's time, passengers who missed a flight, staff hours paid; worse in
  red, better in green, with an arrow. Under it the problem card with what to try and "See staffing at 05:45".
- Main button: *Run the day*.

## Time horizons without confusion

Flow works on a design day; Roster on a week or a season. Do not add a global period selector. Instead:

- **Staff** shows a week (or season) timeline; pressing a day opens that day.
- **Simulate** always shows one day; its title says which ("Mon 14 July, forecast").
- A week of tests appears in Staff as one row per day with its worst problem, so a planner scans seven answers
  in one look.

## Who sees what (server version)

- **Planner:** all workspaces they are licensed for.
- **Duty manager:** Simulate and Staff for today and tomorrow, read-mostly.
- **Board:** the report only, with the key figures and what to look at.
Same app, fewer tabs per role; nothing is a separate product.

## How to check a new module against this

Before a module ships, a first-time user (an operations person who has not seen it) must answer its main
question on the sample airport within five minutes, unaided, while thinking aloud. Write down where they hesitate;
fix those places before release. The browser tests cover the same path.
