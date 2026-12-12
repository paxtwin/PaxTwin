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
4. **Start from a question, not a module.** The Getting started guide becomes a start screen with the
   questions people actually have, each opening the right workspace with the right panels:
   - "Will the terminal cope with next summer's peak?" (Design + Simulate)
   - "How many screeners do I need on Monday morning?" (Staff)
   - "Does next week's roster hold?" (Staff → test)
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
