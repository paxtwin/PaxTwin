# Tests

Two suites. Run both before every release; a version is only tagged when both are green.

## Engine tests (no browser needed)
    npm test            # or: node --test tests/*.test.js

Sixteen engine tests, including drawn queues, airline → flight overrides, baggage timing, remote stands and shared-queue dispatch. The big one simulates the full sample day (about 3,200 passengers) and checks every 10 simulated minutes that:
- nobody stands inside a wall, obstacle, counter or security lane
- well-wishers never enter a queue
- queues stay in order and each counter, kiosk or lane serves one party at a time
- shops, toilets and the lounge never exceed their capacity
- boarded + missed = all passengers, and fewer than 2% miss their flight
- down escalators carry nobody up, the lift is used, goodbyes happen
- the same seed always gives exactly the same day
- arriving and departing passengers never share space; Schengen arrivals never pass passport control and non-Schengen always do
- nobody leaves a belt before their bags are on it, each flight uses one belt, one party per spot round a belt
- customs stops few Schengen and more non-Schengen passengers
- welcomers meet their parties and all go home; keen shoppers spend more than budget travellers; passengers with long waits airside stop more often than those with short ones

Five behaviour tests (tests/behaviour.test.js) run the first four hours with people as individuals and check every 30 s that:
- groups split up at APV, security and boarding, members are served at the same time on different lanes, no unit ever serves two people at once, and security counts people, not groups
- one member of a waiting group goes off alone and comes back, only while the group waits; venue occupancy never goes negative
- groups that can't sit together take separate seats nearby, and no seat is ever held by two parties
- fewer than 6 % of people walking or standing have a stranger closer than 0.45 m, and group members don't overlap
- well-wishers wait closer to walls, columns and benches than a random free spot would be

## Browser smoke test
    pip install playwright && python3 tests/ui_smoke.py [path/to/three.module.js]

Opens the app in headless Chrome and clicks through it: opens in Design with palette and tools and no play controls, Simulate shows its own tabs, loads without errors, strangers keep apart in the browser too, dragging a café from the palette onto the plan lands where dropped, the inspector hides operations fields in Design, box select and align top, the measure tool, redo, the layout can't be dragged while simulating, the operations table closes a counter and switches off all kiosks, all three views, realistic graphics, dragging and undo, adding a floor and a venue, drawing a freeform wall (and checking people can't walk through it), drawing a queue by hand and turning a prebuilt one into an editable shape, overriding an airline setting on one flight, blank pax worked out from seats, colouring by flight, an AODB-style CSV (other column names, two days, ICAO airports), following a passenger in plan and walk view, linking a queue to a counter by dragging, the baggage belt card, live heat maps, arrivals in the results, welcomers and passenger kinds in the results, an HTML report compared with a baseline, a video recording, underlay import (good and bad file), CSV schedule import, save then reopen a scenario unchanged, results panel.
