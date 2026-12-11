# Module spec: Cost and income

Status: **preview (working)** · id `finance` · code in `packages/modules/finance/src/index.ts`

## What it does now

For each simulated day it prices what the run actually used and what it earned:

| Cost | Basis |
|---|---|
| Check-in agents | staffed desk-hours (open hours × staffed positions) × rate |
| Bag drop attendant | hours the bag drop bank is open × rate |
| Security screeners | lane-hours × screeners per lane × rate |
| Gate agents | gate-hours × agents per gate × rate |
| Border police | booth-hours × rate (0 when the state pays) |
| Equipment | kiosks, self bag drops, security lanes, e-gates in use × cost per day |

| Income | Basis |
|---|---|
| Passenger service charge | boarded passengers × charge |
| Security charge | boarded passengers × charge |
| Check-in desk rent | desk-hours × rate (0 when the airport is the handler) |
| Concessions | shop and food sales from the simulation × concession share |

Shown in Results and in the HTML report: income, cost, net per departing passenger, a table with the basis of
each line, and CSV. The default rates are **placeholders** and the section says so until any rate is changed.
Rates are set under Passengers → Cost and income, or through the experts' spreadsheet (`module.finance.*`).

## Next

- Rent, energy, cleaning and maintenance per m² of the layout (the plan knows the areas).
- Landing and parking charges by MTOW and time on stand (with airside), BHS running costs (with sortation),
  staff cost from the roster (with staff).
- Year view: design day × day types of the schedule season; investment comparison (net present value of a layout
  change against the baseline: equipment cost, staff saved, passengers no longer missing flights).

## Checks

`computeFinance` is pure and tested (`tests/core.test.ts`): line amounts equal the resource hours times rates;
income follows boarded passengers; net = income − cost.
