// Terminal flow engine — kinds of unit, passenger types, aircraft types, defaults, unit templates.
import { hm } from './util';

// ---------- object footprints (local rects) ----------
export const COUNTER_W = 2.4, KIOSK_W = 0.8;
export const OBJ_TYPES = {
  bench: { name: 'Bench', w: 2.0, d: 0.6, h: 0.45, seats: 3 }, planter: { name: 'Planter', w: 1.2, d: 1.2, h: 0.9 },
  table: { name: 'Table', w: 0.9, d: 0.9, h: 0.75 }, column: { name: 'Column', w: 0.6, d: 0.6, h: 0 }, rcolumn: { name: 'Round column', w: 0.6, d: 0.6, h: 0, round: true },
  sign: { name: 'Sign / totem', w: 0.6, d: 0.3, h: 2.2 }, barrier: { name: 'Barrier / screen', w: 3.0, d: 0.15, h: 1.1 },
  desk: { name: 'Info desk', w: 2.5, d: 1.0, h: 1.05 }, block: { name: 'Other block', w: 1.0, d: 1.0, h: 1.0 },
  fids: { name: 'FIDS screens, standing', w: 2.2, d: 0.4, h: 2.4 }, fidsHang: { name: 'FIDS screens, hanging', w: 2.2, d: 0.3, h: 0, walkable: true },
  ad: { name: 'Advertising lightbox', w: 1.4, d: 0.3, h: 2.2 }, totem: { name: 'Wayfinding totem', w: 0.5, d: 0.5, h: 2.4 },
  carpet: { name: 'Carpet / floor finish', w: 6, d: 4, h: 0, walkable: true }, guide: { name: 'Floor guidance line', w: 8, d: 0.2, h: 0, walkable: true, guide: true }
};
export const VENUE_TYPES = {
  shop: { name: 'Shop', w: 10, d: 7, capacity: 30, dwellMin: 5, dwellMax: 15, spend: 20 },
  food: { name: 'Restaurant / café', w: 12, d: 8, capacity: 60, dwellMin: 15, dwellMax: 35, spend: 14 },
  toilet: { name: 'Toilets', w: 7, d: 6, capacity: 10, dwellMin: 2, dwellMax: 5, spend: 0 },
  lounge: { name: 'Business lounge', w: 18, d: 12, capacity: 120, dwellMin: 0, dwellMax: 0, spend: 0 }
};
export const CONNECTOR_TYPES = {
  escalator: { name: 'Escalator', w: 1.2, len: 12, speed: 0.5, headway: 1.1, capacity: 1, cycle: 0, dir: 'up' },
  stairs: { name: 'Stairs', w: 2.4, len: 10, speed: 0.45, headway: 0.5, capacity: 1, cycle: 0, dir: 'both' },
  lift: { name: 'Lift', w: 2.4, len: 2.4, speed: 0, headway: 0, capacity: 13, cycle: 50, dir: 'both' }
};
export const lvOf = o => (o && o.level) || 'L0';
// process units other than counters and bag tag kiosks; people pass THROUGH them (service side = local +z, far side = local -z)
export const STATION_TYPES = {
  apv: { name: 'APV gate', w: 1.0, d: 1.8, tPax: 7, tPax2: 0, cv: 0.3, failRate: 0.04, tFail: 25, tAfter: 0, positions: 1 },
  security: { name: 'Security lane', w: 3.2, d: 9, tPax: 22, tPax2: 0, cv: 0.5, failRate: 0.1, tFail: 60, tAfter: 40, positions: 1 },
  egate: { name: 'E-gate (ABC)', w: 1.0, d: 2.6, tPax: 16, tPax2: 0, cv: 0.3, failRate: 0.08, tFail: 0, tAfter: 0, positions: 1 },
  'passport-eu': { name: 'Passport booth, EU only', w: 2.4, d: 2.4, tPax: 30, tPax2: 0, cv: 0.4, failRate: 0.01, tFail: 120, tAfter: 0, positions: 1 },
  passport: { name: 'Passport booth, all', w: 2.4, d: 2.4, tPax: 35, tPax2: 75, cv: 0.5, failRate: 0.02, tFail: 120, tAfter: 0, positions: 1 },
  gate: { name: 'Boarding gate', w: 2.2, d: 1.0, tPax: 7, tPax2: 0, cv: 0.35, failRate: 0, tFail: 0, tAfter: 0, positions: 2 },
  // arrivals
  arrdoor: { name: 'Arrival door', w: 2.4, d: 0.4, area: 'schengen', mode: 'bridge', tPax: 0, tPax2: 0, cv: 0, failRate: 0, tFail: 0, tAfter: 0, positions: 1 },
  oneway: { name: 'One-way gate', w: 1.4, d: 2.0, tPax: 2.5, tPax2: 0, cv: 0.3, failRate: 0, tFail: 0, tAfter: 0, positions: 1 },
  carousel: { name: 'Baggage carousel', w: 4.6, d: 20, feedRate: 22, maxFlights: 2, tPax: 0, tPax2: 0, cv: 0, failRate: 0, tFail: 0, tAfter: 0, positions: 1 },
  customs: { name: 'Customs desk', w: 2.0, d: 1.2, tPax: 150, tPax2: 0, cv: 0.6, failRate: 0, tFail: 0, tAfter: 0, positions: 1 }
};
// who passengers are: each kind has its own appetite for shops, food and toilets, and spends differently (multipliers on the base rates)
export const PERSONAS = {
  business: { name: 'Business traveller', shop: 0.4, food: 0.9, toilet: 0.8, spend: 1.4, dwell: 0.8 },
  leisure: { name: 'Holidaymaker', shop: 1, food: 1, toilet: 1, spend: 1, dwell: 1 },
  shopper: { name: 'Keen shopper', shop: 2.6, food: 1, toilet: 1, spend: 1.7, dwell: 1.4 },
  budget: { name: 'Budget traveller', shop: 0.35, food: 0.45, toilet: 1, spend: 0.5, dwell: 0.8 },
  anxious: { name: 'Nervous flyer', shop: 0.3, food: 0.5, toilet: 1.5, spend: 0.7, dwell: 0.7 },
  family: { name: 'Family with children', shop: 0.8, food: 1.5, toilet: 1.9, spend: 1.3, dwell: 1.1 }
};
// checks everyone passes on their own (a family still keeps together before and after)
// equipment reliability: mean hours between breakdowns and mean minutes to repair, by kind of unit
export const RELIAB = { sbd: [8, 25], kiosk: [12, 15], egate: [10, 20], apv: [16, 10], security: [30, 30], oneway: [40, 10] };
// opening hours: '' or 'auto' (follows flights), 'demand' (opened and closed by queue length), 'closed',
// or spans with an optional number of positions or lanes: '04:30-09:00@3, 09:00-13:00@1, 15:00-18:00'
export function parseHours(h) {
  const v = String(h == null ? '' : h).trim().toLowerCase();
  if (!v || v === 'auto') return null;
  if (v === 'demand' || v === 'on demand') return { demand: true };
  if (v === 'closed' || v === 'off') return { closed: true };
  const spans = [];
  for (const part of v.split(/[,;]/)) {
    const m = part.trim().match(/^(\d{1,2}[:.]?\d{2})\s*-\s*(\d{1,2}[:.]?\d{2})(?:\s*@\s*(\d+))?$/); if (!m) continue;
    const a = hm(m[1].replace('.', ':')), b0 = hm(m[2].replace('.', ':')); if (!(a >= 0) || !(b0 >= 0)) continue;
    spans.push([a, b0 < a ? b0 + 86400 : b0, m[3] != null ? Math.max(0, +m[3]) : null]);
  }
  return spans.length ? { spans } : { bad: true };
}
// every party and person record has the same shape from the start (fast property access for a few thousand of them)
export const PARTY_KEYS = ['walked', 'lx', 'lz', 'wlv', 'xpath', 'wcN', 'wcQ', 'id', 'body', 'bk', 'bodyF', 'crowd', 'f', 'al', 'size', 'mem', 'bags', 'trolley', 'route', 'etag', 'stage', 'speed', 'react', 'eu', 'egate', 'group', 'ignorer', 'react2', 'x', 'z', 'vx', 'vz', 'hx', 'hz', 'state', 'tArr', 'rec', 'failed', 'near', 'lounge', 'persona', 'prm', 'liftPref', 'vr', 'lv', 'elev', 'liftOnly', 'li', 'formF', 'seated', 'q', 'goal', 'cur', 'hi', 'stuckN', 'chk', 'path', 'formQ', 'formQPer', 'len', 's', 'v', 'moving', 'rt', 'server', 'svcEnd', 'thr', 'tAfter', 'board', 'until', 'visits', 'need', 'needT', 'gate', 'zone', 'nav', 'navPt', 'spotLv', 'seat', 'seats', 'spot', 'conn', 'ride', 'pathFor', 'stuck', 'pi', 'pending', 'jobs', 'memPos', 'splitQ', 'regroup', 'wcWho', 'venue', 'trip', 'seat2', 'oslot', 'sideUntil', 'sideAng', 'hold', 'rescue', 'ri', 'rescueUntil', 'noRescue', 'qLat', 'pri', 'escortP', 'byeAt', 'byeDone', 'byeWait', 'vqT', 'egateFailed', 'boarded', 'tExit', 'missedAt', 'missInfo', 'missed', 'arr', 'claimBags', 'bagReady', 'car', 'slot', 'claimC', 'meet', 'meetFor', 'met', 'exited', 'awaitT', 'escort', 'host', 'wq', 'byeUntil', 'greeter', 'tReady', 'help', 'rerouted', 'fallback', 'unserved', 'bKey', 'cslot', 'exitDoor', 'exitAt', 'exitSwitched', 'via'];
// Every party is a copy of one template, so all share one hidden class with fast fields. (Adding the fields one by
// one in a loop leaves V8 with slow dictionary objects, which made a day about twice as slow.) A field set on a party
// anywhere in the engine must be listed above; the engine tests check this.
const PARTY_TEMPLATE = (() => { const t = {}; for (const k of PARTY_KEYS) t[k] = undefined; return t; })();
export function mkParty(init) { return Object.assign({ ...PARTY_TEMPLATE }, init); }
export const INDIV = { apv: 1, security: 1, egate: 1, passport: 1, 'passport-eu': 1, board: 1, oneway: 1 };
// how much someone standing minds a spot: best 0.6–2 m from a wall, column or barrier (the "edge effect"), worst in the open
export function edgeScore(d) { return d < 0.5 ? 3 : d <= 2 ? 0 : Math.min(6, (d - 2) * 0.8); }
export const ARR_ONLY = { arrdoor: 1, oneway: 1, carousel: 1, customs: 1 }; // station kinds that only ever serve arriving passengers
export const flowOf = o => ARR_ONLY[o.kind] ? 'arr' : (o.flow === 'arr' ? 'arr' : 'dep');
export const NO_QUEUE = { arrdoor: 1, carousel: 1 }; // stations no queue feeds
// which free unit at the head of a shared queue takes the next party
export const DISPATCH = { free: 'Longest free first', nearest: 'Nearest to the queue', order: 'In link order', random: 'Random' };
export const PKIND = k => k === 'gate' ? 'board' : k; // station kind → the queue kind that feeds it
export const LANDSIDE = { kiosk: 1, sbd: 1, manual: 1, bp: 1 };
export const KIND_NAMES = { manual: 'Manual check-in', bp: 'Boarding pass at counter', sbd: 'Self bag drop', kiosk: 'Bag tag kiosk', apv: 'APV gates', security: 'Security', egate: 'E-gates', 'passport-eu': 'Passport, EU booths', passport: 'Passport, all booths', board: 'Boarding', oneway: 'One-way gate', customs: 'Customs check', claim: 'Baggage claim' };
export const QUEUE_KINDS = ['manual', 'sbd', 'kiosk', 'apv', 'security', 'egate', 'passport-eu', 'passport', 'board', 'oneway', 'customs'];
// aircraft types: typical seat counts (ICAO code, with common IATA codes as aliases); a flight's own seats value wins
export const AC_TYPES = {
  AT72: { name: 'ATR 72', seats: 70 }, AT76: { name: 'ATR 72-600', seats: 72 }, DH8D: { name: 'Dash 8-400', seats: 78 }, CRJ9: { name: 'CRJ900', seats: 90 }, E190: { name: 'Embraer 190', seats: 100 }, E195: { name: 'Embraer 195', seats: 120 }, E295: { name: 'Embraer 195-E2', seats: 136 },
  BCS1: { name: 'A220-100', seats: 116 }, BCS3: { name: 'A220-300', seats: 145 }, A319: { name: 'A319', seats: 144 }, A320: { name: 'A320', seats: 180 }, A20N: { name: 'A320neo', seats: 186 }, A321: { name: 'A321', seats: 220 }, A21N: { name: 'A321neo', seats: 232 },
  B737: { name: 'Boeing 737-700', seats: 149 }, B738: { name: 'Boeing 737-800', seats: 189 }, B38M: { name: 'Boeing 737 MAX 8', seats: 189 }, B739: { name: 'Boeing 737-900', seats: 215 }, B752: { name: 'Boeing 757-200', seats: 200 },
  A332: { name: 'A330-200', seats: 250 }, A333: { name: 'A330-300', seats: 290 }, B763: { name: 'Boeing 767-300', seats: 250 }, B788: { name: 'Boeing 787-8', seats: 240 }, B789: { name: 'Boeing 787-9', seats: 290 }
};
export const AC_ALIAS = { AT7: 'AT72', ATR: 'AT72', DH4: 'DH8D', CR9: 'CRJ9', E90: 'E190', E95: 'E195', 295: 'E295', 221: 'BCS1', 223: 'BCS3', 319: 'A319', 320: 'A320', '32N': 'A20N', 321: 'A321', '32Q': 'A21N', '73G': 'B737', '73W': 'B737', 738: 'B738', '73H': 'B738', '7M8': 'B38M', 739: 'B739', '73J': 'B739', 752: 'B752', 332: 'A332', 333: 'A333', 763: 'B763', 788: 'B788', 789: 'B789' };
export function acInfo(t) { if (!t) return null; const k = String(t).trim().toUpperCase().replace(/[\s-]/g, ''); return AC_TYPES[k] ? Object.assign({ code: k }, AC_TYPES[k]) : AC_ALIAS[k] ? Object.assign({ code: AC_ALIAS[k] }, AC_TYPES[AC_ALIAS[k]]) : null; }
// settings an airline gives all its flights; any of them can be overridden on a single flight (flight.over)
export const ARR_KEYS = ['arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'customsShare', 'meetShare'];
export const FLIGHT_KEYS = ['arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'customsShare', 'meetShare', 'loadFactor', 'showMean', 'showSd', 'ciOpen', 'ciClose', 'sbd', 'sbdShare', 'etagShare', 'bagless', 'bagsPerPax', 'bpShare', 'euShare', 'loungeShare', 'boardModel', 'groups', 'priorityShare', 'callInterval', 'boardStart', 'boardClose', 'strict', 'ignoreShare', 'ciAlloc', 'ciDesks', 'ciList'];
export const AIRLINE_DEFAULTS = { ciAlloc: 'airline', ciDesks: 2, ciList: '', meetShare: null, arrDoorOpen: null, deboardRate: null, bagFirst: null, unloadRate: null, arrBagShare: null, arrBagsPerPax: null, customsShare: null, loadFactor: 0.8, showMean: null, showSd: null, ciOpen: null, ciClose: null, loungeShare: 0.06, sbd: false, sbdShare: 0, etagShare: 0, bagless: 0.3, bagsPerPax: 1.1, euShare: 0.7, bpShare: 0.1, boardModel: 'groups', groups: 3, priorityShare: 0.1, callInterval: 4, boardStart: 35, boardClose: 15, strict: false, ignoreShare: 0.25 };
// ---- unit templates: the airport's own kinds of unit, built from existing behaviours (v5.2)
// service = a step people are served at (a queue in front, process time, staffed positions), inserted into routes;
// venue = a place people choose to visit while they wait (capacity, time inside, spend, appetite);
// seat = seating with a number of seats; prop = an obstacle or a walkable finish. Each may carry its own 3D model.
export const TPL_DEFAULTS = {
  service: { w: 1.6, d: 1.2, h: 1.1, tPax: 30, tPax2: 0, cv: 0.4, failRate: 0, tFail: 0, tAfter: 0, positions: 1, flow: 'dep', after: 'security', share: 1, who: 'all', airlines: '', indiv: true },
  venue: { w: 6, d: 5, h: 2.6, capacity: 20, dwellMin: 5, dwellMax: 15, spend: 0, need: 0.1, like: 'shop', seated: false },
  seat: { w: 2.4, d: 0.7, h: 0.45, seats: 4 },
  prop: { w: 1, d: 1, h: 1, walkable: false }
};
export const TPL_AFTER = { dep: ['start', 'checkin', 'security', 'passport', 'gate'], arr: ['start', 'passport', 'claim', 'end'] };
export const tplKey = id => 'tpl:' + id;
