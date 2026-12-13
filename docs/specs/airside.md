# Module spec: Apron, taxiways and runway

Status: planned · id `airside` · interfaces in `packages/modules/airside/src/index.ts`

## Questions it answers

- Does the flight schedule fit on the stands, with buffers, aircraft size limits and neighbouring-stand rules?
- How many buses are needed for remote stands, and how does bussing change boarding times in the terminal?
- How long are taxi times, and where does the single runway become the limit (peak-hour movements, departure
  queue, de-icing days)?

## Scope for a small airport

One runway (for example 12/30) with its exits and holding points, a taxiway network, contact and remote stands
(some walk-out), turnaround templates by aircraft type, passenger buses, de-icing as an optional process.
Air traffic control rules are represented by separation times, not by a full ATC model.

## Inputs

- **Stands** (position, heading, largest ICAO code letter, contact or remote, linked gate, walking distance,
  bus time, adjacent stands that cannot be used at the same time).
- **Taxi network** (nodes, edges with length, code limit, one-way).
- **Runway** (in-use direction, arrival/departure separation, runway occupancy times).
- **Turnaround templates** per aircraft type (minimum turn, tasks and their timing, needs like GPU).
- **Allocation rules** (fixed per flight or by rules: contact first, airline preference, buffer minutes).
- **Buses** (number, capacity, loading time, speed).
- Schedule: the same flights and arrivals as the terminal scenario (one source of truth).

## Model

1. Stand allocation (rules first, then a repair search for conflicts), reported as a Gantt chart.
2. Turnaround: tasks per flight from the template, resource use (buses, GPU), on-block/off-block times.
3. Taxi: shortest permitted route on the network with speed by segment; conflicts resolved first-come.
4. Runway: sequence of arrivals and departures with separations; departure queue at the holding point.
5. Bussing: buses as a shared fleet; boarding windows passed back to the terminal model, where gates use them
   instead of fixed boarding times.

## Outputs

`AirsideResults`: stand conflicts, stand use, taxi times, runway movements and delay, boarding windows per
flight (with bus or walk). Results section with stand Gantt and runway chart; plan of the apron with stands,
routes and aircraft at a chosen time; 3D aircraft at stands.

## Links

- Terminal: gate and boarding times (`airside:stand-changed`, boarding windows); arrivals timing from on-block.
- Staff: bus drivers, marshallers, gate agents.
- Finance: landing and parking charges (by MTOW and time), bus costs.
- Sortation: late bags per flight.

## Questions for the airport

Stand list with codes and adjacency rules; taxiway codes; runway separations used in practice; turnaround times
by handler; bus fleet; de-icing procedure and capacity.
