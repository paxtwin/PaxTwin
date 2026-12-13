// Terminal flow engine: public API (same as the former engine.js global CheckinSim)
import './sim/arrivals';
import './sim/passengers';
import './sim/operations';
import './sim/problems';
import './sim/journey';
import './sim/queues';
import './sim/movement';
import './sim/bodies';
import './sim/results';
import { VERSION, fmtT, hm, mulberry32, tf, toLocal } from './util';
import { AC_TYPES, PARTY_KEYS, AIRLINE_DEFAULTS, ARR_KEYS, CONNECTOR_TYPES, DISPATCH, FLIGHT_KEYS, KIND_NAMES, LANDSIDE, OBJ_TYPES, PERSONAS, QUEUE_KINDS, RELIAB, STATION_TYPES, TPL_AFTER, TPL_DEFAULTS, VENUE_TYPES, acInfo, flowOf, lvOf, parseHours, tplKey } from './catalogue';
import { benchSeats, connectorPts, connectorRect, counterRect, counterServicePoints, entrancePoint, exitPoint, formation, isCustomQ, kioskRect, kioskServicePoint, objectRect, offsetLine, pathAt, queueDist, queueGeometry, queueRect, queueToPath, rectCorners, stationPoints, stationRect, venueDoor, venueRect, zoneRect } from './geometry';
import { testTerminal } from './testterminal';
import { defaultScenario, flightParams, flightPax, flightSeats, normTemplates, normalize, registerTemplates, validateUnderlay } from './scenario';
import { analyze } from './analyze';
import { Sim } from './sim/core';

export const api = { PARTY_KEYS, TPL_DEFAULTS, TPL_AFTER, tplKey, registerTemplates: s => { normTemplates(s); registerTemplates(s); return s; }, parseHours, RELIAB, PERSONAS, DISPATCH, ARR_KEYS, flowOf, AC_TYPES, acInfo, FLIGHT_KEYS, flightParams, flightPax, flightSeats, isCustomQ, queueDist, queueToPath, offsetLine, VENUE_TYPES, CONNECTOR_TYPES, connectorPts, connectorRect, venueRect, venueDoor, lvOf, STATION_TYPES, KIND_NAMES, QUEUE_KINDS, AIRLINE_DEFAULTS, LANDSIDE, stationRect, stationPoints, zoneRect, OBJ_TYPES, objectRect, benchSeats, validateUnderlay, VERSION, create: (s, o) => new Sim(s, o), analyze, defaultScenario, testTerminal, normalize, queueGeometry, pathAt, counterRect, kioskRect, queueRect, counterServicePoints, kioskServicePoint, tf, toLocal, hm, fmtT, rectCorners, entrancePoint, exitPoint, mulberry32, formation };
export default api;
