/* Terminal passenger-flow simulator — simulation engine (shared by page and workers).
   Journey: entrance → check-in / bag drop / bag tag kiosk / boarding-pass print → APV → security → passport (non-Schengen) → waiting area → boarding.
   Units: metres, seconds. World: x along entrance wall (0..hall.w), z depth (0 = counter wall .. hall.d = entrance wall). */
(function (root) {
  'use strict';
  const VERSION = '5.1';
  const DEG = Math.PI / 180;

  // ---------- small helpers ----------
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hm(s) { if (typeof s === 'number') return s; const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '').trim()); return m ? (+m[1]) * 3600 + (+m[2]) * 60 : 0; }
  function fmtT(t) { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); }
  function tf(o, lx, lz) { const a = (o.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a); return [o.x + lx * c - lz * s, o.z + lx * s + lz * c]; }
  function toLocal(o, x, z) { const a = (o.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), dx = x - o.x, dz = z - o.z; return [dx * c + dz * s, -dx * s + dz * c]; }
  function pct(arr, p) { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); const i = Math.min(a.length - 1, Math.max(0, Math.ceil(p / 100 * a.length) - 1)); return a[i]; }
  function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function acceptsAirline(list, code) { return !list || !list.length || list.indexOf('*') >= 0 || list.indexOf(code) >= 0; }

  // ---------- object footprints (local rects) ----------
  const COUNTER_W = 2.4, KIOSK_W = 0.8;
  const OBJ_TYPES = {
    bench: { name: 'Bench', w: 2.0, d: 0.6, h: 0.45, seats: 3 }, planter: { name: 'Planter', w: 1.2, d: 1.2, h: 0.9 },
    table: { name: 'Table', w: 0.9, d: 0.9, h: 0.75 }, column: { name: 'Column', w: 0.6, d: 0.6, h: 0 },
    sign: { name: 'Sign / totem', w: 0.6, d: 0.3, h: 2.2 }, barrier: { name: 'Barrier / screen', w: 3.0, d: 0.15, h: 1.1 },
    desk: { name: 'Info desk', w: 2.5, d: 1.0, h: 1.05 }, block: { name: 'Other block', w: 1.0, d: 1.0, h: 1.0 },
    fids: { name: 'FIDS screens, standing', w: 2.2, d: 0.4, h: 2.4 }, fidsHang: { name: 'FIDS screens, hanging', w: 2.2, d: 0.3, h: 0, walkable: true },
    ad: { name: 'Advertising lightbox', w: 1.4, d: 0.3, h: 2.2 }, totem: { name: 'Wayfinding totem', w: 0.5, d: 0.5, h: 2.4 },
    carpet: { name: 'Carpet / floor finish', w: 6, d: 4, h: 0, walkable: true }, guide: { name: 'Floor guidance line', w: 8, d: 0.2, h: 0, walkable: true, guide: true }
  };
  const VENUE_TYPES = {
    shop: { name: 'Shop', w: 10, d: 7, capacity: 30, dwellMin: 5, dwellMax: 15, spend: 20 },
    food: { name: 'Restaurant / café', w: 12, d: 8, capacity: 60, dwellMin: 15, dwellMax: 35, spend: 14 },
    toilet: { name: 'Toilets', w: 7, d: 6, capacity: 10, dwellMin: 2, dwellMax: 5, spend: 0 },
    lounge: { name: 'Business lounge', w: 18, d: 12, capacity: 120, dwellMin: 0, dwellMax: 0, spend: 0 }
  };
  const CONNECTOR_TYPES = {
    escalator: { name: 'Escalator', w: 1.2, len: 12, speed: 0.5, headway: 1.1, capacity: 1, cycle: 0, dir: 'up' },
    stairs: { name: 'Stairs', w: 2.4, len: 10, speed: 0.45, headway: 0.5, capacity: 1, cycle: 0, dir: 'both' },
    lift: { name: 'Lift', w: 2.4, len: 2.4, speed: 0, headway: 0, capacity: 13, cycle: 50, dir: 'both' }
  };
  const lvOf = o => (o && o.level) || 'L0';
  function connectorPts(c) { // [bottom point on c.from, top point on c.to]
    if (c.kind === 'lift') { const d = tf(c, 0, c.len / 2 + 0.7); return [d, d]; }
    return [tf(c, 0, c.len / 2 + 0.7), tf(c, 0, -c.len / 2 - 0.7)];
  }
  function connectorRect(c) { return { x0: -c.w / 2, x1: c.w / 2, z0: -c.len / 2, z1: c.len / 2 }; }
  function venueRect(v) { return { x0: -v.w / 2, x1: v.w / 2, z0: -v.d / 2, z1: v.d / 2 }; }
  function venueDoor(v) { return tf(v, 0, v.d / 2 + 0.7); }
  // process units other than counters and bag tag kiosks; people pass THROUGH them (service side = local +z, far side = local -z)
  const STATION_TYPES = {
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
  const PERSONAS = {
    business: { name: 'Business traveller', shop: 0.4, food: 0.9, toilet: 0.8, spend: 1.4, dwell: 0.8 },
    leisure: { name: 'Holidaymaker', shop: 1, food: 1, toilet: 1, spend: 1, dwell: 1 },
    shopper: { name: 'Keen shopper', shop: 2.6, food: 1, toilet: 1, spend: 1.7, dwell: 1.4 },
    budget: { name: 'Budget traveller', shop: 0.35, food: 0.45, toilet: 1, spend: 0.5, dwell: 0.8 },
    anxious: { name: 'Nervous flyer', shop: 0.3, food: 0.5, toilet: 1.5, spend: 0.7, dwell: 0.7 },
    family: { name: 'Family with children', shop: 0.8, food: 1.5, toilet: 1.9, spend: 1.3, dwell: 1.1 }
  };
  // checks everyone passes on their own (a family still keeps together before and after)
  // equipment reliability: mean hours between breakdowns and mean minutes to repair, by kind of unit
  const RELIAB = { sbd: [8, 25], kiosk: [12, 15], egate: [10, 20], apv: [16, 10], security: [30, 30], oneway: [40, 10] };
  // opening hours: '' or 'auto' (follows flights), 'demand' (opened and closed by queue length), 'closed',
  // or spans with an optional number of positions or lanes: '04:30-09:00@3, 09:00-13:00@1, 15:00-18:00'
  function parseHours(h) {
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
  function mix32(h) { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
  function hashStr(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // every party and person record has the same shape from the start (fast property access for a few thousand of them)
  const PARTY_KEYS = ['xpath', 'wcN', 'wcQ', 'id', 'body', 'bk', 'bodyF', 'crowd', 'f', 'al', 'size', 'mem', 'bags', 'trolley', 'route', 'etag', 'stage', 'speed', 'react', 'eu', 'egate', 'group', 'ignorer', 'react2', 'x', 'z', 'vx', 'vz', 'hx', 'hz', 'state', 'tArr', 'rec', 'failed', 'near', 'lounge', 'persona', 'prm', 'liftPref', 'vr', 'lv', 'elev', 'liftOnly', 'li', 'formF', 'seated', 'q', 'goal', 'cur', 'hi', 'stuckN', 'chk', 'path', 'formQ', 'formQPer', 'len', 's', 'v', 'moving', 'rt', 'server', 'svcEnd', 'thr', 'tAfter', 'board', 'until', 'visits', 'need', 'needT', 'gate', 'zone', 'nav', 'navPt', 'spotLv', 'seat', 'seats', 'spot', 'conn', 'ride', 'pathFor', 'stuck', 'pi', 'pending', 'jobs', 'memPos', 'splitQ', 'regroup', 'wcWho', 'venue', 'trip', 'seat2', 'oslot', 'sideUntil', 'sideAng', 'hold', 'rescue', 'ri', 'rescueUntil', 'escortP', 'byeAt', 'byeDone', 'byeWait', 'vqT', 'egateFailed', 'boarded', 'tExit', 'missedAt', 'missInfo', 'missed', 'arr', 'claimBags', 'bagReady', 'car', 'slot', 'claimC', 'meet', 'meetFor', 'met', 'exited', 'awaitT', 'escort', 'host', 'wq', 'byeUntil', 'greeter', 'tReady', 'help', 'rerouted', 'fallback', 'unserved'];
  function mkParty(init) { const p = {}; for (let i = 0; i < PARTY_KEYS.length; i++) p[PARTY_KEYS[i]] = undefined; return Object.assign(p, init); }
  const INDIV = { apv: 1, security: 1, egate: 1, passport: 1, 'passport-eu': 1, board: 1, oneway: 1 };
  // how much someone standing minds a spot: best 0.6–2 m from a wall, column or barrier (the "edge effect"), worst in the open
  function edgeScore(d) { return d < 0.5 ? 3 : d <= 2 ? 0 : Math.min(6, (d - 2) * 0.8); }
  const ARR_ONLY = { arrdoor: 1, oneway: 1, carousel: 1, customs: 1 }; // station kinds that only ever serve arriving passengers
  const flowOf = o => ARR_ONLY[o.kind] ? 'arr' : (o.flow === 'arr' ? 'arr' : 'dep');
  const NO_QUEUE = { arrdoor: 1, carousel: 1 }; // stations no queue feeds
  // which free unit at the head of a shared queue takes the next party
  const DISPATCH = { free: 'Longest free first', nearest: 'Nearest to the queue', order: 'In link order', random: 'Random' };
  const PKIND = k => k === 'gate' ? 'board' : k; // station kind → the queue kind that feeds it
  const LANDSIDE = { kiosk: 1, sbd: 1, manual: 1, bp: 1 };
  const KIND_NAMES = { manual: 'Manual check-in', bp: 'Boarding pass at counter', sbd: 'Self bag drop', kiosk: 'Bag tag kiosk', apv: 'APV gates', security: 'Security', egate: 'E-gates', 'passport-eu': 'Passport, EU booths', passport: 'Passport, all booths', board: 'Boarding', oneway: 'One-way gate', customs: 'Customs check', claim: 'Baggage claim' };
  const QUEUE_KINDS = ['manual', 'sbd', 'kiosk', 'apv', 'security', 'egate', 'passport-eu', 'passport', 'board', 'oneway', 'customs'];
  function stationRect(o) { return { x0: -o.w / 2, x1: o.w / 2, z0: -o.d / 2, z1: o.d / 2 }; }
  function stationPoints(o) {
    const n = Math.max(1, o.positions | 0), pts = [];
    for (let i = 0; i < n; i++) { const lx = n === 1 ? 0 : (i - (n - 1) / 2) * (o.w / n); pts.push({ svc: tf(o, lx, o.d / 2 + 0.6), thr: tf(o, lx, -o.d / 2 - (o.kind === 'gate' ? 0.35 : 0.9)) }); }
    return pts;
  }
  function zoneRect(z) { return { x0: -z.w / 2, x1: z.w / 2, z0: -z.d / 2, z1: z.d / 2 }; }
  function rectDist(o, r, x, z) { const l = toLocal(o, x, z); const dx = Math.max(r.x0 - l[0], 0, l[0] - r.x1), dz = Math.max(r.z0 - l[1], 0, l[1] - r.z1); return Math.hypot(dx, dz); }
  function nearestZone(zones, x, z, kind) { let best = null, bd = 15; for (const zn of zones) { if (kind && zn.kind !== kind) continue; const d = rectDist(zn, zoneRect(zn), x, z); if (d < bd) { bd = d; best = zn; } } if (!best && kind) return nearestZone(zones, x, z); return best; }
  function inRect(o, r, x, z) { const l = toLocal(o, x, z); return l[0] >= r.x0 && l[0] <= r.x1 && l[1] >= r.z0 && l[1] <= r.z1; }
  // aircraft types: typical seat counts (ICAO code, with common IATA codes as aliases); a flight's own seats value wins
  const AC_TYPES = {
    AT72: { name: 'ATR 72', seats: 70 }, AT76: { name: 'ATR 72-600', seats: 72 }, DH8D: { name: 'Dash 8-400', seats: 78 }, CRJ9: { name: 'CRJ900', seats: 90 }, E190: { name: 'Embraer 190', seats: 100 }, E195: { name: 'Embraer 195', seats: 120 }, E295: { name: 'Embraer 195-E2', seats: 136 },
    BCS1: { name: 'A220-100', seats: 116 }, BCS3: { name: 'A220-300', seats: 145 }, A319: { name: 'A319', seats: 144 }, A320: { name: 'A320', seats: 180 }, A20N: { name: 'A320neo', seats: 186 }, A321: { name: 'A321', seats: 220 }, A21N: { name: 'A321neo', seats: 232 },
    B737: { name: 'Boeing 737-700', seats: 149 }, B738: { name: 'Boeing 737-800', seats: 189 }, B38M: { name: 'Boeing 737 MAX 8', seats: 189 }, B739: { name: 'Boeing 737-900', seats: 215 }, B752: { name: 'Boeing 757-200', seats: 200 },
    A332: { name: 'A330-200', seats: 250 }, A333: { name: 'A330-300', seats: 290 }, B763: { name: 'Boeing 767-300', seats: 250 }, B788: { name: 'Boeing 787-8', seats: 240 }, B789: { name: 'Boeing 787-9', seats: 290 }
  };
  const AC_ALIAS = { AT7: 'AT72', ATR: 'AT72', DH4: 'DH8D', CR9: 'CRJ9', E90: 'E190', E95: 'E195', 295: 'E295', 221: 'BCS1', 223: 'BCS3', 319: 'A319', 320: 'A320', '32N': 'A20N', 321: 'A321', '32Q': 'A21N', '73G': 'B737', '73W': 'B737', 738: 'B738', '73H': 'B738', '7M8': 'B38M', 739: 'B739', '73J': 'B739', 752: 'B752', 332: 'A332', 333: 'A333', 763: 'B763', 788: 'B788', 789: 'B789' };
  function acInfo(t) { if (!t) return null; const k = String(t).trim().toUpperCase().replace(/[\s-]/g, ''); return AC_TYPES[k] ? Object.assign({ code: k }, AC_TYPES[k]) : AC_ALIAS[k] ? Object.assign({ code: AC_ALIAS[k] }, AC_TYPES[AC_ALIAS[k]]) : null; }
  // settings an airline gives all its flights; any of them can be overridden on a single flight (flight.over)
  const ARR_KEYS = ['arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'customsShare', 'meetShare'];
  const FLIGHT_KEYS = ['arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'customsShare', 'meetShare', 'loadFactor', 'showMean', 'showSd', 'ciOpen', 'ciClose', 'sbd', 'sbdShare', 'etagShare', 'bagless', 'bagsPerPax', 'bpShare', 'euShare', 'loungeShare', 'boardModel', 'groups', 'priorityShare', 'callInterval', 'boardStart', 'boardClose', 'strict', 'ignoreShare', 'ciAlloc', 'ciDesks', 'ciList'];
  const AIRLINE_DEFAULTS = { ciAlloc: 'airline', ciDesks: 2, ciList: '', meetShare: null, arrDoorOpen: null, deboardRate: null, bagFirst: null, unloadRate: null, arrBagShare: null, arrBagsPerPax: null, customsShare: null, loadFactor: 0.8, showMean: null, showSd: null, ciOpen: null, ciClose: null, loungeShare: 0.06, sbd: false, sbdShare: 0, etagShare: 0, bagless: 0.3, bagsPerPax: 1.1, euShare: 0.7, bpShare: 0.1, boardModel: 'groups', groups: 3, priorityShare: 0.1, callInterval: 4, boardStart: 35, boardClose: 15, strict: false, ignoreShare: 0.25 };
  function objectRect(o) { return { x0: -o.w / 2, x1: o.w / 2, z0: -o.d / 2, z1: o.d / 2 }; }
  function benchSeats(o) {
    const n = Math.max(1, Math.floor(o.w / 0.65)), pts = [];
    for (let i = 0; i < n; i++) pts.push(tf(o, (i - (n - 1) / 2) * (o.w / n), 0));
    return pts;
  }
  function validateUnderlay(u) {
    if (!u || typeof u !== 'object') throw new Error('not a JSON object');
    if (u.schema !== 'checkin-sim-underlay/1') throw new Error('schema must be "checkin-sim-underlay/1"');
    if (u.units !== 'm') throw new Error('units must be "m"');
    if (!Array.isArray(u.layers)) throw new Error('"layers" must be a list');
    let n = 0; const warn = [];
    const ok = p => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 5000 && Math.abs(p[1]) <= 5000 && p[0] >= -500 && p[1] >= -500;
    u.layers.forEach((L, i) => {
      if (!L || !L.name) throw new Error('layer ' + (i + 1) + ' has no name');
      if (['reference', 'wall', 'obstacle', 'glass', 'window'].indexOf(L.role) < 0) throw new Error('layer "' + L.name + '": role must be reference, wall, glass, window or obstacle');
      if (L.color && !/^#[0-9a-fA-F]{6}$/.test(L.color)) throw new Error('layer "' + L.name + '": color must be #rrggbb');
      if (L.thickness != null && !(L.thickness >= 0.05 && L.thickness <= 2)) throw new Error('layer "' + L.name + '": thickness must be 0.05–2 m');
      for (const g of L.polylines || []) { if (!Array.isArray(g) || g.length < 2) throw new Error('layer "' + L.name + '": a polyline has fewer than 2 points'); g.forEach(p => { if (!ok(p)) throw new Error('layer "' + L.name + '": bad point ' + JSON.stringify(p)); }); n += g.length; }
      for (const g of L.polygons || []) {
        if (!Array.isArray(g) || g.length < 3) throw new Error('layer "' + L.name + '": a polygon has fewer than 3 points'); g.forEach(p => { if (!ok(p)) throw new Error('layer "' + L.name + '": bad point ' + JSON.stringify(p)); }); n += g.length;
        if (L.role === 'obstacle') { let a = 0; for (let k = 0, j = g.length - 1; k < g.length; j = k++) a += (g[j][0] + g[k][0]) * (g[j][1] - g[k][1]); if (Math.abs(a / 2) > 2000) warn.push('Layer "' + L.name + '" has a solid shape of ' + Math.round(Math.abs(a / 2)) + ' m², probably an outline that should be a wall or reference'); }
      }
    });
    if (n > 300000) throw new Error(n + ' points; the limit is 300,000');
    if (u.image && (typeof u.image.data !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(u.image.data))) throw new Error('image.data must be a PNG, JPEG or WebP data URL');
    return { points: n, warnings: warn };
  }
  function counterRect(c) { const w = c.width || COUNTER_W; return { x0: -w / 2, x1: w / 2, z0: -1.3, z1: 0.5 }; }
  function kioskRect() { return { x0: -0.4, x1: 0.4, z0: -0.35, z1: 0.35 }; }
  function queueRect(q) {
    if (Array.isArray(q.path) && q.path.length >= 2) { // footprint of the two belt lines
      const h = Math.max(0.6, q.w) / 2; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of offsetLine(q.path, h).concat(offsetLine(q.path, -h))) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      return { x0, x1, z0, z1 };
    }
    const hw = q.L / 2, hd = q.lanes * q.w / 2; return { x0: -hw, x1: hw, z0: -hd, z1: hd };
  }
  function counterServicePoints(c) {
    const n = Math.max(1, c.positions | 0), w = c.width || COUNTER_W, pts = [];
    for (let i = 0; i < n; i++) { const lx = n === 1 ? 0 : (i - (n - 1) / 2) * (w / n); pts.push(tf(c, lx, 1.35)); }
    return pts;
  }
  function kioskServicePoint(k) { return tf(k, 0, 0.95); }
  function rectCorners(o, r) { return [tf(o, r.x0, r.z0), tf(o, r.x1, r.z0), tf(o, r.x1, r.z1), tf(o, r.x0, r.z1)]; }

  // ---------- queue geometry (serpentine) ----------
  // effective settings of one flight: built-in defaults < airline < flight overrides < scenario-wide values where the airline left them blank
  function flightParams(scn, f) {
    const a = (scn.airlines || []).find(x => x.code === f.airline) || {}, P = scn.params || {};
    const r = Object.assign({}, AIRLINE_DEFAULTS, a);
    const o = f.over || {}; for (const k of FLIGHT_KEYS) if (o[k] !== undefined && o[k] !== null && o[k] !== '') r[k] = o[k];
    for (const k of ['showMean', 'showSd', 'ciOpen', 'ciClose', 'arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'meetShare']) if (r[k] == null || r[k] === '') r[k] = P[k];
    if (r.customsShare == null || r.customsShare === '') r.customsShare = f.schengen === false ? P.customsNonSch : P.customsSch;
    return r;
  }
  // passengers on a flight: the pax figure when given, otherwise seats × load factor
  function flightSeats(f) { if (+f.seats > 0) return +f.seats; const a = acInfo(f.acType); return a ? a.seats : 0; }
  function flightPax(scn, f) { if (f.pax !== '' && f.pax != null && isFinite(+f.pax) && +f.pax >= 0) return Math.round(+f.pax); return Math.round(flightSeats(f) * (+flightParams(scn, f).loadFactor || 0)); }

  // a drawn queue: q.path is its centre line in the queue's own coordinates (around q.x, q.z, turned by q.rot)
  function isCustomQ(q) { return Array.isArray(q.path) && q.path.length >= 2; }
  function offsetLine(pts, d) { // polyline shifted sideways by d (left of travel when d > 0), mitred corners
    const n = pts.length, out = [];
    const nrm = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1) { const m = i === 0 ? nrm(pts[0], pts[1]) : nrm(pts[n - 2], pts[n - 1]); out.push([pts[i][0] + m[0] * d, pts[i][1] + m[1] * d]); continue; }
      const m1 = nrm(pts[i - 1], pts[i]), m2 = nrm(pts[i], pts[i + 1]); let mx = m1[0] + m2[0], mz = m1[1] + m2[1]; const ml = Math.hypot(mx, mz);
      if (ml < 1e-6) { out.push([pts[i][0] + m1[0] * d, pts[i][1] + m1[1] * d]); continue; }
      mx /= ml; mz /= ml; const cos = mx * m1[0] + mz * m1[1], k = d / Math.max(0.35, cos);
      out.push([pts[i][0] + mx * k, pts[i][1] + mz * k]);
    }
    return out;
  }
  function customGeometry(q) {
    const w = Math.max(0.6, q.w), lp = q.path;
    const path = lp.map(p => tf(q, p[0], p[1]));
    const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const len = cum[cum.length - 1];
    const u0 = (() => { const dx = lp[1][0] - lp[0][0], dz = lp[1][1] - lp[0][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; })();
    const n = lp.length, u1 = (() => { const dx = lp[n - 1][0] - lp[n - 2][0], dz = lp[n - 1][1] - lp[n - 2][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; })();
    const entry = tf(q, lp[0][0] - u0[0] * 0.7, lp[0][1] - u0[1] * 0.7), e2 = tf(q, lp[0][0] - u0[0] * 1.7, lp[0][1] - u0[1] * 1.7);
    const exit = tf(q, lp[n - 1][0] + u1[0] * 0.5, lp[n - 1][1] + u1[1] * 0.5);
    const belts = [], posts = [], seen = new Set(), bseen = new Set();
    const addPost = (x, z) => { const key = Math.round(x * 20) + ',' + Math.round(z * 20); if (!seen.has(key)) { seen.add(key); posts.push([x, z]); } };
    for (const side of [1, -1]) {
      const off = offsetLine(lp, side * w / 2).map(p => tf(q, p[0], p[1]));
      for (let i = 1; i < off.length; i++) {
        const a = off[i - 1], b = off[i], sl = Math.hypot(b[0] - a[0], b[1] - a[1]); if (sl < 0.1) continue;
        const m = Math.max(1, Math.ceil(sl / 2.4)); let prev = a; addPost(a[0], a[1]);
        for (let j = 1; j <= m; j++) {
          const p = [a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m];
          const key = [Math.round(prev[0] * 10), Math.round(prev[1] * 10), Math.round(p[0] * 10), Math.round(p[1] * 10)], k1 = key.join(','), k2 = [key[2], key[3], key[0], key[1]].join(',');
          if (!bseen.has(k1) && !bseen.has(k2)) { bseen.add(k1); belts.push([prev[0], prev[1], p[0], p[1]]); } // two lanes side by side share one belt
          addPost(p[0], p[1]); prev = p;
        }
      }
    }
    return { path, cum, len, entry, entryOut: [e2[0] - entry[0], e2[1] - entry[1]], exit, belts, posts, perRow: w >= 1.5 ? 2 : 1, corners: rectCorners(q, queueRect(q)), custom: true };
  }
  // distance from a point to a queue's floor area (0 inside)
  function queueDist(q, x, z) {
    if (!isCustomQ(q)) return rectDist(q, queueRect(q), x, z);
    const l = toLocal(q, x, z); let d = Infinity; for (let i = 1; i < q.path.length; i++) d = Math.min(d, segDist(l, q.path[i - 1], q.path[i]));
    return Math.max(0, d - Math.max(0.6, q.w) / 2);
  }
  // a prebuilt serpentine as an editable centre line (corner points only)
  function queueToPath(q) {
    const L = Math.max(1, q.L), n = Math.max(1, q.lanes | 0), w = Math.max(0.6, q.w), flip = q.flip ? -1 : 1;
    const laneZ = k => n * w / 2 - w / 2 - k * w, dirOf = k => (k % 2 === 0 ? 1 : -1) * flip;
    const pts = [[-dirOf(0) * L / 2, laneZ(0)]];
    for (let k = 0; k < n; k++) { const d = dirOf(k), x = k === n - 1 ? d * L / 2 : d * (L / 2 - w / 2); pts.push([x, laneZ(k)]); if (k < n - 1) pts.push([x, laneZ(k + 1)]); }
    return pts.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
  }

  function queueGeometry(q) {
    if (isCustomQ(q)) return customGeometry(q);
    const L = Math.max(1, q.L), n = Math.max(1, q.lanes | 0), w = Math.max(0.6, q.w), r = w / 2;
    const flip = q.flip ? -1 : 1;
    const pts = [];
    const laneZ = k => n * w / 2 - w / 2 - k * w;
    const dirOf = k => (k % 2 === 0 ? 1 : -1) * flip;
    const inner = L / 2 - r; // turn centre x magnitude
    const d0 = dirOf(0);
    pts.push([-d0 * L / 2, laneZ(0)]);
    for (let k = 0; k < n; k++) {
      const d = dirOf(k), z = laneZ(k);
      if (k === n - 1) { pts.push([d * L / 2, z]); break; }
      // straight to turn start, then semicircle to next lane
      const cx = d * inner, cz = z - r;
      pts.push([cx, z]);
      for (let i = 1; i <= 6; i++) { const a = Math.PI / 2 - i * Math.PI / 6; pts.push([cx + d * r * Math.cos(a), cz + r * Math.sin(a)]); }
    }
    const path = pts.map(p => tf(q, p[0], p[1]));
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const len = cum[cum.length - 1];
    const dl = dirOf(n - 1);
    const entry = tf(q, -d0 * (L / 2 + 0.7), laneZ(0));
    const entryOut = (() => { const a = tf(q, -d0 * (L / 2 + 1.7), laneZ(0)); return [a[0] - entry[0], a[1] - entry[1]]; })();
    const exit = tf(q, dl * (L / 2 + 0.5), laneZ(n - 1));
    // belts + posts (local segments)
    const segs = [];
    const top = n * w / 2, bot = -n * w / 2;
    segs.push([-L / 2, top, L / 2, top]);
    segs.push([-L / 2, bot, L / 2, bot]);
    for (let k = 0; k < n - 1; k++) { // separator between lane k and k+1, open at lane k's end side
      const d = dirOf(k), zs = laneZ(k) - w / 2;
      segs.push([-d * L / 2, zs, d * (L / 2 - w), zs]);
    }
    for (let k = 0; k < n; k++) {
      const z0 = laneZ(k) - w / 2, z1 = laneZ(k) + w / 2;
      for (const side of [-1, 1]) {
        const isEntry = k === 0 && side === -d0, isExit = k === n - 1 && side === dl;
        if (!isEntry && !isExit) segs.push([side * L / 2, z0, side * L / 2, z1]);
      }
    }
    const belts = [], posts = [], seen = new Set();
    const addPost = (x, z) => { const key = Math.round(x * 50) + ',' + Math.round(z * 50); if (!seen.has(key)) { seen.add(key); posts.push([x, z]); } };
    for (const s of segs) {
      const a = tf(q, s[0], s[1]), b = tf(q, s[2], s[3]);
      const sl = Math.hypot(b[0] - a[0], b[1] - a[1]); if (sl < 0.05) continue;
      const m = Math.max(1, Math.ceil(sl / 2.4));
      let prev = a; addPost(a[0], a[1]);
      for (let i = 1; i <= m; i++) { const p = [a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m]; belts.push([prev[0], prev[1], p[0], p[1]]); addPost(p[0], p[1]); prev = p; }
    }
    return { path, cum, len, entry, entryOut, exit, belts, posts, perRow: w >= 1.5 ? 2 : 1, corners: rectCorners(q, queueRect(q)) };
  }
  function pathAt(g, s) {
    const cum = g.cum, p = g.path; if (s <= 0) { const dx = p[1][0] - p[0][0], dz = p[1][1] - p[0][1], l = Math.hypot(dx, dz) || 1; return [p[0][0] + dx / l * s, p[0][1] + dz / l * s, dx / l, dz / l]; }
    if (s >= g.len) { const n = p.length - 1, dx = p[n][0] - p[n - 1][0], dz = p[n][1] - p[n - 1][1], l = Math.hypot(dx, dz) || 1; return [p[n][0], p[n][1], dx / l, dz / l]; }
    let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1, f = (s - cum[lo]) / seg; const dx = p[hi][0] - p[lo][0], dz = p[hi][1] - p[lo][1], l = Math.hypot(dx, dz) || 1;
    return [p[lo][0] + dx * f, p[lo][1] + dz * f, dx / l, dz / l];
  }

  // ---------- party formation ----------
  // items: {ds (distance behind front), lat (lateral), t: 0 person 1 suitcase 2 trolley 3 backpack 4 bag-on-trolley}
  function formation(p, perRow) {
    const items = []; let cur = 0;
    if (p.trolley) {
      items.push({ ds: 0.55, lat: 0, t: 2, o: 0 });
      for (let b = 0; b < Math.min(p.bags, 4); b++) items.push({ ds: 0.35 + (b % 2) * 0.4, lat: (b < 2 ? 0 : 0.02), t: 4, h: 0.45 + Math.floor(b / 2) * 0.3, o: 0 });
      cur = 1.1;
    }
    const rows = Math.ceil(p.size / perRow);
    let m = 0;
    for (let r = 0; r < rows; r++) {
      const inRow = Math.min(perRow, p.size - m);
      const dsRow = cur + 0.25;
      let hasCase = false;
      for (let c = 0; c < inRow; c++, m++) {
        const lat = inRow === 2 ? (c - 0.5) * 0.56 : 0;
        items.push({ ds: dsRow, lat, t: 0, m });
        if (p.mem[m].bp) items.push({ ds: dsRow + 0.2, lat, t: 3, o: m });
        if (p.mem[m].cabin && !p.mem[m].bags) items.push({ ds: dsRow + 0.32, lat: lat + (inRow === 2 ? (c ? 0.12 : -0.12) : 0.2), t: 5, o: m });
        if (!p.trolley && p.mem[m].bags > 0) hasCase = true;
      }
      cur = dsRow + 0.25;
      if (hasCase) {
        let mm = m - inRow;
        for (let c = 0; c < inRow; c++, mm++) {
          const nb = p.trolley ? 0 : p.mem[mm].bags;
          for (let b = 0; b < nb; b++) items.push({ ds: cur + 0.2, lat: (inRow === 2 ? (c - 0.5) * 0.56 : 0) + (nb === 2 ? (b - 0.5) * 0.3 : 0), t: 1, o: mm });
        }
        cur += 0.45;
      }
    }
    return { items, len: cur };
  }

  // ---------- default scenario ----------
  function defaultScenario() {
    // Sample terminal, 200 × 75 m on one level. Check-in hall on the right (x 100–200), security in the middle,
    // Schengen airside top-left, passport control across the middle, non-Schengen airside bottom-left.
    const X = 100; // check-in hall offset
    const counters = [];
    const groups = [[1, 3, 'manual', ['D']], [4, 7, 'manual', ['C']], [8, 10, 'manual', ['A', 'B']], [11, 14, 'sbd', ['A', 'B']]];
    for (const g of groups) for (let i = g[0]; i <= g[1]; i++) {
      const sbd = g[2] === 'sbd';
      counters.push({ id: 'C' + i, name: String(i), x: +(X + 30 + (i - 0.5) * 2.8).toFixed(2), z: 1.5, rot: 0, mode: g[2], airlines: g[3].slice(), hours: 'auto', positions: 1, tPax: sbd ? 35 : 70, tBag: sbd ? 45 : 22, tBP: 30, cv: 0.4, failRate: sbd ? 0.07 : 0 });
    }
    const kiosks = [];
    for (let i = 0; i < 6; i++) kiosks.push({ id: 'K' + (i + 1), name: 'K' + (i + 1), x: X + 99.35, z: +(21 + i * 1.8).toFixed(2), rot: 90, active: true, tPax: 25, tBag: 22, cv: 0.35, failRate: 0.03 });
    const cx = i => X + 30 + (i - 0.5) * 2.8;
    const st = (kind, id, name, x, z, rot, extra) => Object.assign({ id, kind, name, x, z, rot, active: true, hours: 'auto' }, clone(STATION_TYPES[kind]), extra || {}, { name });
    const stations = [];
    for (let i = 0; i < 4; i++) stations.push(st('apv', 'S' + (i + 1), 'APV ' + (i + 1), X, 5 + i * 2, 270));
    for (let i = 0; i < 6; i++) stations.push(st('security', 'S' + (5 + i), 'Lane ' + (i + 1), 80, +(4 + i * 3.6).toFixed(1), 270, { hours: 'demand' }));
    [8, 10, 12, 14].forEach((x, i) => stations.push(st('egate', 'S' + (11 + i), 'E-gate ' + (i + 1), x, 46, 180)));
    [20, 23.4].forEach((x, i) => stations.push(st('passport-eu', 'S' + (15 + i), 'EU booth ' + (i + 1), x, 46, 180)));
    [30, 33.4, 36.8].forEach((x, i) => stations.push(st('passport', 'S' + (17 + i), 'Booth ' + (i + 1), x, 46, 180)));
    [14, 28, 42, 58].forEach((x, i) => stations.push(st('gate', 'G' + (i + 1), 'A' + (i + 1), x, 5, 0)));
    [17, 35, 55].forEach((x, i) => stations.push(st('gate', 'G' + (i + 5), 'B' + (i + 1), x, 70, 180)));
    // arrivals: doors from the air bridges into closed corridors (Schengen north, non-Schengen south), down to the baggage hall
    [14, 28, 42, 58].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 1), 'Arrival door A' + (i + 1), x, 0.3, 0, { area: 'schengen' })));
    [17, 35, 55].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 5), 'Arrival door B' + (i + 1), x, 74.7, 180, { area: 'nonschengen' })));
    [23.7, 25.2, 26.7].forEach((z, i) => stations.push(st('oneway', 'S' + (30 + i), 'One-way gate ' + (i + 1), 10, z, 90)));
    [44, 46.5, 49].forEach((z, i) => stations.push(st('passport', 'S' + (33 + i), 'Arrivals booth ' + (i + 1), 10, z, 90, { flow: 'arr' })));
    stations.push(st('passport-eu', 'S36', 'Arrivals EU booth', 10, 51.5, 90, { flow: 'arr' }));
    [53.3, 54.4].forEach((z, i) => stations.push(st('egate', 'S' + (37 + i), 'Arrivals e-gate ' + (i + 1), 10, z, 90, { flow: 'arr' })));
    [20, 32, 44].forEach((x, i) => stations.push(st('carousel', 'B' + (i + 1), 'Belt ' + (i + 1), x, 28, 0)));
    [36, 40].forEach((x, i) => stations.push(st('customs', 'S' + (40 + i), 'Customs ' + (i + 1), x, 53, 180)));
    const q = (id, name, kind, x, z, rot, L, lanes, w, flip, targets) => ({ id, name, kind, x, z, rot, L, lanes, w, flip, airlines: ['*'], targets, capOverride: 0 });
    const queues = [
      q('Q1', 'Airline D', 'manual', +((cx(1) + cx(3)) / 2).toFixed(2), 10, 0, 7.2, 5, 1.2, false, ['C1', 'C2', 'C3']),
      q('Q2', 'Airline C', 'manual', +((cx(4) + cx(7)) / 2).toFixed(2), 10, 0, 10, 5, 1.2, false, ['C4', 'C5', 'C6', 'C7']),
      q('Q3', 'A + B check-in', 'manual', +((cx(8) + cx(10)) / 2).toFixed(2), 9.4, 0, 7.2, 4, 1.2, false, ['C8', 'C9', 'C10']),
      q('Q4', 'Bag drop A + B', 'sbd', +((cx(11) + cx(14)) / 2).toFixed(2), 9.4, 0, 10, 4, 1.2, true, ['C11', 'C12', 'C13', 'C14']),
      q('Q5', 'Bag tag kiosks', 'kiosk', X + 93, 25.5, 90, 9, 3, 1.2, false, kiosks.map(k => k.id)),
      q('Q6', 'APV', 'apv', X + 4.5, 8, 270, 8, 5, 1.2, false, ['S1', 'S2', 'S3', 'S4']),
      q('Q7', 'Security', 'security', 91.6, 15, 270, 22, 6, 1.2, true, ['S5', 'S6', 'S7', 'S8', 'S9', 'S10']),
      q('Q8', 'E-gates', 'egate', 11, 41.7, 180, 8, 3, 1.2, false, ['S11', 'S12', 'S13', 'S14']),
      q('Q9', 'Passport EU', 'passport-eu', 21.7, 41.7, 180, 6.4, 3, 1.2, false, ['S15', 'S16']),
      q('Q10', 'Passport all', 'passport', 33.4, 41.1, 180, 9, 4, 1.2, false, ['S17', 'S18', 'S19'])
    ];
    stations.filter(s => s.kind === 'gate').forEach((g, i) => {
      const top = g.rot === 0;
      queues.push(q('Q' + (11 + i), 'Gate ' + g.name, 'board', g.x, top ? 8.2 : 66.8, top ? 0 : 180, 7, 2, 1.2, false, [g.id]));
    });
    queues.push(q('Q20', 'One-way gates', 'oneway', 5, 25.2, 0, 6, 1, 1.4, false, ['S30', 'S31', 'S32']));
    queues.push(q('Q21', 'Arrivals passport', 'passport', 5, 43.4, 0, 7, 3, 1.2, false, ['S33', 'S34', 'S35'])); // joined from the west, so a spill-over crowd builds away from the booths
    queues.push(q('Q22', 'Arrivals passport EU', 'passport-eu', 5, 49.8, 0, 6, 1, 1.2, false, ['S36']));
    queues.push(q('Q23', 'Arrivals e-gates', 'egate', 5.4, 54, 0, 6, 1, 1.2, false, ['S37', 'S38']));
    queues.push(q('Q24', 'Customs', 'customs', 38, 46.5, 90, 4.5, 1, 1.2, false, ['S40', 'S41']));
    const L1 = { level: 'L1' }; const up = o => Object.assign(o, L1);
    stations.filter(o => ['egate', 'passport-eu', 'passport', 'gate', 'arrdoor'].includes(o.kind) && o.flow !== 'arr').forEach(up);
    queues.filter(o => ['egate', 'passport-eu', 'passport', 'board'].includes(o.kind) && !/^Arrivals/.test(o.name)).forEach(up);
    const zones = [
      { id: 'Z1', name: 'Schengen departures', kind: 'schengen', level: 'L1', x: 41.5, z: 18.5, rot: 0, w: 49, d: 19 },
      { id: 'Z2', name: 'Non-Schengen departures', kind: 'nonschengen', level: 'L1', x: 38, z: 59, rot: 0, w: 60, d: 14 },
      { id: 'Z3', name: 'Welcomers', kind: 'meet', level: 'L0', x: 24, z: 66.5, rot: 0, w: 22, d: 9 }
    ];
    const objects = [];
    let oi = 1; const ob = (type, name, x, z, rot, w, d, level) => objects.push({ id: 'O' + (oi++), type, name, x, z, rot: rot || 0, w: w || OBJ_TYPES[type].w, d: d || OBJ_TYPES[type].d, level: level || 'L0' });
    // landside, ground floor
    ob('bench', 'Bench', X + 30, 40); ob('bench', 'Bench', X + 34, 40); ob('bench', 'Bench', X + 66, 40); ob('bench', 'Bench', X + 70, 40);
    ob('planter', 'Planter', X + 32, 42.2); ob('planter', 'Planter', X + 68, 42.2); ob('desk', 'Info desk', X + 50, 52, 180);
    ob('fids', 'Departures FIDS', X + 50, 30, 180); ob('fids', 'Departures FIDS', X + 50, 30.4, 0);
    ob('totem', 'Wayfinding totem', X + 40, 66); ob('totem', 'Wayfinding totem', X + 60, 66);
    ob('ad', 'Ad lightbox', X + 15, 40, 90); ob('ad', 'Ad lightbox', X + 85, 45, 270);
    ob('carpet', 'Entrance mat', X + 50, 72.5, 0, 12, 4);
    ob('guide', 'Guide line to security', 122, 16, 0, 36, 0.2);
    ob('fidsHang', 'Security FIDS', 92, 27, 0, 3, 0.3);
    // airside, first floor: Schengen seating rows, back to back
    for (const z of [12, 12.7, 19, 19.7, 25, 25.7]) for (const x of [20, 23, 30, 33, 41, 44, 52, 55, 62]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
    for (const z of [55, 55.7, 62, 62.7]) for (const x of [11, 14, 26, 29, 40, 43, 56]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
    // baggage hall, ground floor under the airside
    for (const x of [26, 38]) for (const z of [14, 42]) ob('bench', 'Seats', x, z, 90, 2.4, 0.6);
    ob('fids', 'Baggage FIDS', 14, 20, 90, 2.2, 0.4); ob('fids', 'Baggage FIDS', 14, 36, 90, 2.2, 0.4);
    ob('ad', 'Ad lightbox', 52, 20, 270, 1.4, 0.3); ob('totem', 'Exit totem', 50, 64, 0, 0.5, 0.5);
    ob('guide', 'Guide line to exit', 43, 66, 90, 14, 0.2);
    // meeting hall beyond customs: welcomers wait here behind a rail, by the doors from the baggage hall
    ob('barrier', 'Meeting rail', 36, 66, 90, 12, 0.1); ob('fids', 'Arrivals FIDS', 24, 60, 0, 2.2, 0.4);
    for (const x of [16, 20, 28, 32]) ob('bench', 'Seats', x, 71, 0, 2.4, 0.6);
    ob('fidsHang', 'Gate FIDS', 35, 10.5, 0, 3, 0.3, 'L1'); ob('fids', 'Gate FIDS', 64, 9, 0, 2.2, 0.4, 'L1'); ob('fidsHang', 'Gate FIDS', 35, 50, 180, 3, 0.3, 'L1');
    ob('totem', 'Gates A / passport', 40, 39, 0, 0.5, 0.5, 'L1'); ob('totem', 'Gates B', 20, 49, 0, 0.5, 0.5, 'L1');
    ob('ad', 'Ad lightbox', 36.5, 29.5, 0, 1.4, 0.3, 'L1'); ob('ad', 'Ad lightbox', 66, 30, 270, 1.4, 0.3, 'L1');
    ob('guide', 'Guide line to passport control', 53, 38.6, 0, 26, 0.2, 'L1');
    ob('carpet', 'Lounge carpet', 8, 26.5, 0, 11, 17, 'L1');
    const venues = [
      { id: 'V1', kind: 'lounge', name: 'Business lounge', area: 'schengen', level: 'L1', x: 8, z: 26.5, rot: 270, w: 18, d: 12 },
      { id: 'V2', kind: 'shop', name: 'Duty free', area: 'schengen', level: 'L1', x: 30, z: 33, rot: 180, w: 10, d: 7, hours: '04:30-21:00' },
      { id: 'V3', kind: 'food', name: 'Café-bar', area: 'schengen', level: 'L1', x: 45, z: 33, rot: 180, w: 12, d: 8, hours: '04:00-22:00' },
      { id: 'V4', kind: 'toilet', name: 'Toilets A', area: 'schengen', level: 'L1', x: 57, z: 34, rot: 180, w: 8, d: 6, capacity: 16 },
      { id: 'V5', kind: 'food', name: 'Café B', area: 'nonschengen', level: 'L1', x: 66, z: 57, rot: 90, w: 8, d: 8, capacity: 30 },
      { id: 'V6', kind: 'toilet', name: 'Toilets B', area: 'nonschengen', level: 'L1', x: 66, z: 67, rot: 90, w: 6, d: 6, capacity: 8 }
    ].map(v => Object.assign(clone(VENUE_TYPES[v.kind]), v));
    const connectors = [
      { id: 'T1', kind: 'escalator', name: 'Escalator up', from: 'L0', to: 'L1', x: 71.2, z: 12, rot: 0, dir: 'up' },
      { id: 'T2', kind: 'escalator', name: 'Escalator down', from: 'L0', to: 'L1', x: 72.6, z: 12, rot: 0, dir: 'down' },
      { id: 'T3', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 68.6, z: 12, rot: 0, len: 10 },
      { id: 'T4', kind: 'lift', name: 'Lift', from: 'L0', to: 'L1', x: 64, z: 24, rot: 0 },
      { id: 'T5', kind: 'escalator', name: 'Arrivals escalator A', from: 'L0', to: 'L1', x: 1.6, z: 9.6, rot: 0, dir: 'down' },
      { id: 'T6', kind: 'stairs', name: 'Arrivals stairs A', from: 'L0', to: 'L1', x: 4.6, z: 9.6, rot: 0, len: 10 },
      { id: 'T7', kind: 'escalator', name: 'Arrivals escalator B', from: 'L0', to: 'L1', x: 1.6, z: 65.4, rot: 180, dir: 'down' },
      { id: 'T8', kind: 'stairs', name: 'Arrivals stairs B', from: 'L0', to: 'L1', x: 4.6, z: 65.4, rot: 180, len: 10 }
    ].map(c => Object.assign(clone(CONNECTOR_TYPES[c.kind]), c));
    // building walls as an underlay: outer shell drawn by the hall; partitions here, with gaps where units sit in the line
    const gapsAlong = (axis, at, from, to, units) => {
      const iv = units.map(u => { const c = axis === 'z' ? u.z : u.x; return [c - u.w / 2, c + u.w / 2]; }).sort((a, b) => a[0] - b[0]);
      const segs = []; let cur = from;
      for (const v of iv) { if (v[0] - cur > 0.05) segs.push([cur, v[0]]); cur = Math.max(cur, v[1]); }
      if (to - cur > 0.05) segs.push([cur, to]);
      return segs.map(s => axis === 'z' ? [[at, +s[0].toFixed(2)], [at, +s[1].toFixed(2)]] : [[+s[0].toFixed(2), at], [+s[1].toFixed(2), at]]);
    };
    const apvs = stations.filter(s => s.kind === 'apv'), pc = stations.filter(s => s.z === 46 && s.level === 'L1'), arrLine = stations.filter(s => s.x === 10 && s.flow === 'arr' || s.kind === 'oneway');
    const grid = []; for (let x = 12; x < 200; x += 12) grid.push([[x, 0], [x, 75]]);
    const col = ([x, z]) => [[x - 0.3, z - 0.3], [x + 0.3, z - 0.3], [x + 0.3, z + 0.3], [x - 0.3, z + 0.3]];
    const underlay = { schema: 'checkin-sim-underlay/1', name: 'Sample terminal, two floors', source: 'built in', units: 'm', hall: { w: 200, d: 75, h: 12 },
      layers: [
        { name: 'Grid', role: 'reference', color: '#c3c9cf', polylines: grid, level: 'L0' },
        { name: 'Ground floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L0', polylines: [].concat(gapsAlong('z', X, 0, 75, apvs), [[[55, 30], [100, 30]], [[55, 0], [55, 75]]], gapsAlong('z', 10, 0, 75, arrLine), [[[0, 35], [10, 35]], [[10, 58], [40, 58]], [[46, 58], [55, 58]]]) },
        { name: 'Ground floor columns', role: 'obstacle', color: '#8d939b', level: 'L0', polygons: [[124, 30], [176, 30], [62, 4]].map(col) },
        { name: 'First floor grid', role: 'reference', color: '#c3c9cf', polylines: grid.filter(g => g[0][0] < 76), level: 'L1' },
        { name: 'First floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L1', polylines: [].concat(gapsAlong('x', 46, 0, 76, pc), [[[76, 0], [76, 75]]], [[[7, 3.2], [7, 16.5], [0, 16.5]], [[7, 71.8], [7, 58.5], [0, 58.5]]]) },
        { name: 'Arrival corridors', role: 'glass', color: '#5b8db8', thickness: 0.15, level: 'L1', polylines: [[[7, 3.2], [76, 3.2]], [[7, 71.8], [76, 71.8]]] },
        { name: 'First floor columns', role: 'obstacle', color: '#8d939b', level: 'L1', polygons: [[26.5, 22.4], [48, 22.4], [24, 50.5], [48, 50.5]].map(col) }
      ] };
    const fl = [['A', '05:50', 180, 1], ['C', '06:00', 189, 1], ['B', '06:10', 174, 1], ['D', '06:15', 150, 0], ['C', '06:30', 160, 1], ['A', '06:45', 186, 1], ['D', '07:00', 140, 0], ['B', '07:30', 168, 1], ['C', '08:10', 189, 0], ['A', '08:30', 150, 1],
      ['D', '09:00', 120, 0], ['C', '09:20', 170, 1], ['B', '09:45', 160, 1], ['A', '10:30', 186, 1], ['C', '11:00', 150, 0], ['D', '11:20', 130, 0], ['B', '11:45', 140, 1], ['A', '12:15', 180, 1], ['C', '12:40', 165, 1], ['D', '13:00', 120, 0]];
    const num = { A: 101, B: 201, C: 301, D: 401 };
    const flights = fl.map(([a, t, pax, sch]) => { const id = a + (num[a]); num[a] += 2; return { id, airline: a, std: t, pax, gate: '', schengen: !!sch, acType: { A: 'A320', B: 'B738', C: 'B738', D: 'A320' }[a], over: {} }; });
    const arrivals = [['A', '05:10', 150, 1], ['C', '05:20', 160, 1], ['B', '05:35', 140, 1], ['D', '05:40', 120, 0], ['B', '06:25', 165, 1], ['D', '06:35', 130, 0], ['A', '07:55', 170, 1], ['C', '08:40', 150, 0], ['B', '09:05', 150, 1], ['D', '10:35', 110, 0], ['A', '11:40', 160, 1], ['C', '12:05', 140, 1]]
      .map(([a, t, pax, sch], i) => ({ id: a + (900 + i * 2), airline: a, sta: t, pax, from: '', schengen: !!sch, acType: { A: 'A320', B: 'B738', C: 'B738', D: 'A320' }[a], door: '', carousel: '', over: {} }));
    return {
      schema: 'checkin-sim-scenario/3',
      name: 'Sample terminal, two floors',
      hall: { w: 200, d: 75, h: 12, facade: 'glass' },
      walls: [{ id: 'W1', kind: 'glass', level: 'L0', thickness: 0.15, height: 2.4, points: [[145, 55.5], [147, 57.2], [150, 57.8], [153, 57.2], [155, 55.5]] }],
      levels: [{ id: 'L0', name: 'Ground floor', elev: 0, bounds: { x0: 0, z0: 0, x1: 200, z1: 75 } }, { id: 'L1', name: 'First floor, airside', elev: 6, bounds: { x0: 0, z0: 0, x1: 76, z1: 75 } }],
      connectors, venues,
      entrances: [{ id: 'E1', name: 'Entrance', x: X + 50, z: 75, rot: 0, width: 12 }],
      exits: [{ id: 'X1', name: 'To security', x: X, z: 16, rot: 90, width: 4, flow: 'dep' }, { id: 'X2', name: 'Arrivals exit', x: 46, z: 75, rot: 0, width: 8, flow: 'arr' }],
      counters, kiosks, stations, queues, zones, objects, underlay,
      airlines: [
        Object.assign({}, AIRLINE_DEFAULTS, { loungeShare: 0.08, code: 'A', name: 'Airline A', color: '#257de0', sbd: true, sbdShare: 0.65, etagShare: 0.35, bagless: 0.35, bagsPerPax: 1.15, euShare: 0.85, bpShare: 0.05, boardModel: 'groups', groups: 4, priorityShare: 0.12, callInterval: 4, strict: true, ignoreShare: 0.25 }),
        Object.assign({}, AIRLINE_DEFAULTS, { code: 'B', name: 'Airline B', color: '#f47230', sbd: true, sbdShare: 0.5, etagShare: 0.15, bagless: 0.3, bagsPerPax: 1.1, euShare: 0.8, bpShare: 0.08, boardModel: 'zones', groups: 3, priorityShare: 0.08, callInterval: 5, strict: false, ignoreShare: 0.3 }),
        Object.assign({}, AIRLINE_DEFAULTS, { code: 'C', name: 'Airline C', color: '#00b894', ciAlloc: 'flight', ciDesks: 2, bagless: 0.4, bagsPerPax: 1.05, euShare: 0.65, bpShare: 0.12, boardModel: 'free', groups: 1, priorityShare: 0, strict: false, ignoreShare: 0 }),
        Object.assign({}, AIRLINE_DEFAULTS, { code: 'D', name: 'Airline D', color: '#6a4ce2', bagless: 0.2, bagsPerPax: 1.3, euShare: 0.55, bpShare: 0.2, boardModel: 'groups', groups: 3, priorityShare: 0.1, callInterval: 5, strict: false, ignoreShare: 0.35 })
      ],
      flights, arrivals,
      params: {
        seed: 7, dt: 0.25, demandScale: 1, detail: 'people', femaleShare: 0.5, toiletFemaleFactor: 1.5, exitPathFollow: 0.75, exitPathLeave: 0.15,
        breakdowns: true, helpPax: 120, staffDelay: 5, staffClose: 10, sbdGiveUp: 8,
        showMean: 120, showSd: 30, ciOpen: 150, ciClose: 40,
        groupDist: [0.52, 0.28, 0.09, 0.08, 0.03],
        trolleyShare: 0.15, backpackShare: 0.45,
        walkSpeed: 1.25, queueSpeed: 0.75, reactMin: 0.4, reactMax: 1.4, gap: 0.45, startGap: 0.45,
        bubble: 0.9, densityLimit: 1.0, minAisle: 2.0,
        targets: { manual: 20, bp: 15, sbd: 10, kiosk: 5, apv: 5, security: 10, egate: 5, 'passport-eu': 10, passport: 15, board: 15, oneway: 3, customs: 10, claim: 15 },
        escortShare: 0.2, escortMax: 3, farewellMin: 1, farewellMax: 4,
        egateShare: 0.6, seatShare: 0.75, callReactMax: 4, earlyMax: 15,
        needToilet: 0.28, needShop: 0.45, needFood: 0.4, personaMix: { business: 0.15, leisure: 0.45, shopper: 0.15, budget: 0.15, anxious: 0.1 }, prmShare: 0.02, liftShare: 0.04, guideCost: 0.75,
        // arrivals
        arrDoorOpen: 3, deboardRate: 18, bagFirst: 12, unloadRate: 25, arrBagShare: 0.55, arrBagsPerPax: 1.15, pickupSec: 15,
        customsSch: 0.01, customsNonSch: 0.06, busCap: 60, busRide: 4, busGap: 2,
        meetShare: 0.35, meetMax: 3, meetEarlyMin: 5, meetEarlyMax: 30, greetMin: 0.5, greetMax: 1.5
      }
    };
  }

  function normalize(scn) {
    const d = defaultScenario();
    const s = clone(scn);
    s.hall = Object.assign({}, d.hall, s.hall || {});
    s.params = Object.assign({}, d.params, s.params || {});
    s.params.targets = Object.assign({}, d.params.targets, (scn.params || {}).targets || {});
    s.params.personaMix = Object.assign({}, d.params.personaMix, (scn.params || {}).personaMix || {});
    for (const k of ['entrances', 'exits', 'counters', 'kiosks', 'queues', 'airlines', 'flights', 'objects', 'stations', 'zones', 'arrivals', 'levels', 'connectors', 'venues', 'walls', 'paths', 'dims']) if (!Array.isArray(s[k])) s[k] = [];
    s.paths = s.paths.filter(w => Array.isArray(w.points) && w.points.length >= 2).map(w => Object.assign({ units: [], next: '' }, w));
    s.dims = s.dims.filter(d => Array.isArray(d.points) && d.points.length === 2).map(d => Object.assign({ offset: 0.6, text: '' }, d));
    s.walls = s.walls.filter(w => Array.isArray(w.points) && w.points.length >= 2).map(w => Object.assign({ kind: 'wall', thickness: 0.25 }, w));
    if (!s.levels.length) s.levels = [{ id: 'L0', name: 'Ground floor', elev: 0 }];
    s.connectors = s.connectors.map(c => Object.assign({ active: true, from: s.levels[0].id, to: (s.levels[1] || s.levels[0]).id }, clone(CONNECTOR_TYPES[c.kind] || CONNECTOR_TYPES.stairs), c));
    s.venues = s.venues.map(v => Object.assign({ active: true, area: 'schengen' }, clone(VENUE_TYPES[v.kind] || VENUE_TYPES.shop), v));
    if (s.underlay === undefined) s.underlay = null;
    s.airlines = s.airlines.map(a => Object.assign({}, AIRLINE_DEFAULTS, a));
    s.stations = s.stations.map(o => Object.assign({ active: true, hours: 'auto' }, clone(STATION_TYPES[o.kind] || STATION_TYPES.gate), o));
    s.flights.forEach(f => { if (f.schengen === undefined) f.schengen = true; if (f.gate === undefined) f.gate = ''; if (!f.over || typeof f.over !== 'object') f.over = {}; });
    s.queues.forEach(q => { if (q.path !== undefined && !(Array.isArray(q.path) && q.path.length >= 2 && q.path.every(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])))) delete q.path; });
    s.counters.forEach(c => { if (c.tBP == null) c.tBP = 30; if (c.mtbf == null) { c.mtbf = RELIAB.sbd[0]; c.mttr = RELIAB.sbd[1]; } if (c.hours == null) c.hours = 'auto'; });
    s.kiosks.forEach(k => { if (k.mtbf == null) { k.mtbf = RELIAB.kiosk[0]; k.mttr = RELIAB.kiosk[1]; } if (k.hours == null) k.hours = 'auto'; });
    s.stations.forEach(o => { if (o.mtbf == null) { const r = RELIAB[o.kind]; o.mtbf = r ? r[0] : 0; o.mttr = r ? r[1] : 0; } });
    s.venues.forEach(v => { if (v.hours == null) v.hours = 'auto'; if (v.kind === 'toilet' && v.capF == null) { v.capF = Math.ceil((+v.capacity || 10) / 2); v.capM = (+v.capacity || 10) - v.capF; } });
    s.arrivals.forEach(f => { if (f.schengen === undefined) f.schengen = true; if (f.door === undefined) f.door = ''; if (f.carousel === undefined) f.carousel = ''; if (!f.over || typeof f.over !== 'object') f.over = {}; });
    s.queues.forEach(q => { if (!DISPATCH[q.dispatch]) q.dispatch = 'free'; });
    return s;
  }

  // ---------- grid / flow fields ----------
  const CELL = 0.5;
  function Grid(scn, opts) {
    opts = opts || {};
    const LV = opts.level || 'L0', on = o => lvOf(o) === LV;
    const W = scn.hall.w, D = scn.hall.d;
    const cols = Math.ceil(W / CELL), rows = Math.ceil(D / CELL), n = cols * rows;
    const blocked = new Uint8Array(n), hard = new Uint8Array(n), cost = new Float32Array(n).fill(1);
    const lvl = (scn.levels || []).find(l => l.id === LV), B = lvl && lvl.bounds;
    if (B) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; } }
    function cells(o, r, infl, fn) {
      const cs = rectCorners(o, { x0: r.x0 - infl, x1: r.x1 + infl, z0: r.z0 - infl, z1: r.z1 + infl });
      let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (const c of cs) { minx = Math.min(minx, c[0]); maxx = Math.max(maxx, c[0]); minz = Math.min(minz, c[1]); maxz = Math.max(maxz, c[1]); }
      const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL));
      const j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const l = toLocal(o, (i + 0.5) * CELL, (j + 0.5) * CELL);
        if (l[0] >= r.x0 - infl && l[0] <= r.x1 + infl && l[1] >= r.z0 - infl && l[1] <= r.z1 + infl) fn(j * cols + i);
      }
    }
    const mark = (o, r, infl, both) => cells(o, r, infl, k => { blocked[k] = 1; if (both) hard[k] = 1; });
    for (const c of scn.counters) if (on(c)) mark(c, counterRect(c), 0.15, true);
    for (const k of scn.kiosks) if (on(k)) mark(k, kioskRect(k), 0.15, true);
    for (const q of scn.queues) if (on(q)) { if (isCustomQ(q)) cells(q, queueRect(q), 0.1, k => { if (queueDist(q, (k % cols + 0.5) * CELL, (Math.floor(k / cols) + 0.5) * CELL) <= 0.1) blocked[k] = 1; }); else mark(q, queueRect(q), 0.1, false); }
    for (const o of scn.objects || []) if (on(o)) { const t = OBJ_TYPES[o.type] || {}; if (t.guide) cells(o, objectRect(o), 0.35, k => { cost[k] = Math.min(cost[k], scn.params.guideCost || 0.75); }); else if (!t.walkable) mark(o, objectRect(o), 0.15, true); }
    if (!opts.passStations) for (const o of scn.stations || []) if (on(o) && o.kind !== 'arrdoor') mark(o, stationRect(o), 0.1, true);
    for (const v of scn.venues || []) if (on(v)) mark(v, venueRect(v), 0.1, true);
    for (const c of scn.connectors || []) if (c.from === LV || c.to === LV) mark(c, connectorRect(c), 0.1, true);
    const markSeg = (a, b, half) => {
      const minx = Math.min(a[0], b[0]) - half, maxx = Math.max(a[0], b[0]) + half, minz = Math.min(a[1], b[1]) - half, maxz = Math.max(a[1], b[1]) + half;
      const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL)), j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist([(i + 0.5) * CELL, (j + 0.5) * CELL], a, b) <= half) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; }
    };
    for (const w of scn.walls || []) { if (!on(w)) continue; const half = Math.max(0.38, (w.thickness || 0.25) / 2 + 0.2); /* never thinner than a cell's half-diagonal, so nobody slips through */ for (let k = 1; k < w.points.length; k++) markSeg(w.points[k - 1], w.points[k], half); }
    const U = scn.underlay;
    if (U && Array.isArray(U.layers)) for (const L of U.layers) {
      if (L.role !== 'wall' && L.role !== 'obstacle' && L.role !== 'glass' && L.role !== 'window') continue;
      if ((L.level || 'L0') !== LV) continue;
      const half = Math.max(0.38, (L.thickness || 0.2) / 2 + 0.2);
      for (const g of L.polylines || []) for (let k = 1; k < g.length; k++) markSeg(g[k - 1], g[k], half);
      for (const g of L.polygons || []) {
        for (let k = 0; k < g.length; k++) markSeg(g[k], g[(k + 1) % g.length], half);
        if (L.role === 'obstacle') {
          let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const p of g) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); minz = Math.min(minz, p[1]); maxz = Math.max(maxz, p[1]); }
          const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL)), j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inPoly([(i + 0.5) * CELL, (j + 0.5) * CELL], g)) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; }
        }
      }
    }
    this.level = LV; this.cols = cols; this.rows = rows; this.blocked = blocked; this.hard = hard; this.cost = cost; this.W = W; this.D = D;
  }
  Grid.prototype.idx = function (x, z) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return -1; return j * this.cols + i; };
  Grid.prototype.isBlocked = function (x, z) { const k = this.idx(x, z); return k < 0 || this.blocked[k] === 1; };
  // distance from each free cell to the nearest wall, obstacle, unit or queue belt (in metres), for choosing where people like to stand
  Grid.prototype.edgeDist = function (x, z) {
    if (!this.edge) {
      const n = this.cols * this.rows, e = new Uint8Array(n).fill(255), q = new Int32Array(n); let h = 0, t = 0;
      for (let k = 0; k < n; k++) if (this.blocked[k]) { e[k] = 0; q[t++] = k; }
      while (h < t) { const k = q[h++], i = k % this.cols, j = (k / this.cols) | 0, d = e[k] + 1; if (d > 60) continue;
        if (i > 0 && e[k - 1] > d) { e[k - 1] = d; q[t++] = k - 1; } if (i < this.cols - 1 && e[k + 1] > d) { e[k + 1] = d; q[t++] = k + 1; }
        if (j > 0 && e[k - this.cols] > d) { e[k - this.cols] = d; q[t++] = k - this.cols; } if (j < this.rows - 1 && e[k + this.cols] > d) { e[k + this.cols] = d; q[t++] = k + this.cols; } }
      this.edge = e;
    }
    const k = this.idx(x, z); return k < 0 ? 0 : this.edge[k] * CELL;
  };
  Grid.prototype.isHard = function (x, z) { const k = this.idx(x, z); return k < 0 || this.hard[k] === 1; };
  Grid.prototype.nearestFree = function (x, z) {
    let k = this.idx(Math.min(this.W - 0.01, Math.max(0.01, x)), Math.min(this.D - 0.01, Math.max(0.01, z)));
    if (k >= 0 && !this.blocked[k]) return k;
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    for (let r = 1; r < 40; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) continue;
      const kk = j * this.cols + i; if (!this.blocked[kk]) return kk;
    }
    return -1;
  };
  // short-range A* on the walk grid (used for the last stretch to a seat or a waiting spot)
  Grid.prototype.lineFree = function (a, b) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(d / 0.25);
    for (let i = 1; i < n; i++) if (this.isBlocked(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
    return true;
  };
  Grid.prototype.astar = function (sx, sz, tx, tz, maxNodes) {
    const cols = this.cols, rows = this.rows, bl = this.blocked;
    const s0 = this.nearestFree(sx, sz), g0 = this.nearestFree(tx, tz); if (s0 < 0 || g0 < 0) return null;
    const gi = g0 % cols, gj = (g0 / cols) | 0;
    const H = k => { const dx = Math.abs(k % cols - gi), dz = Math.abs(((k / cols) | 0) - gj); return (dx + dz) + (1.4142 - 2) * Math.min(dx, dz); };
    const gs = new Map([[s0, 0]]), came = new Map(), heap = [[H(s0), s0]], closed = new Set();
    const push = (f, k) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    let found = false, n = 0;
    while (heap.length && n++ < (maxNodes || 5000)) {
      const k = pop()[1]; if (closed.has(k)) continue; closed.add(k);
      if (k === g0) { found = true; break; }
      const i = k % cols, j = (k / cols) | 0, gk = gs.get(k);
      for (const nb of NB) {
        const ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
        const kk = jj * cols + ii; if (bl[kk] || closed.has(kk)) continue; if (nb[2] > 1 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
        const ng = gk + nb[2]; if (ng < (gs.has(kk) ? gs.get(kk) : Infinity)) { gs.set(kk, ng); came.set(kk, k); push(ng + H(kk), kk); }
      }
    }
    if (!found) return null;
    const cells = []; for (let k = g0; k !== undefined; k = came.get(k)) cells.push([(k % cols + 0.5) * CELL, (((k / cols) | 0) + 0.5) * CELL]);
    cells.reverse();
    const out = []; let a = [sx, sz], i = 0;
    while (i < cells.length - 1) { let j = cells.length - 1; while (j > i + 1 && !this.lineFree(a, cells[j])) j--; out.push(cells[j]); a = cells[j]; i = j; }
    return out;
  };
  const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  // binary heap on typed arrays (keys = distances, vals = cell index)
  function Heap(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  Heap.prototype.push = function (key, val) {
    if (this.n >= this.k.length) { const k = new Float64Array(this.k.length * 2), v = new Int32Array(this.k.length * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
    let i = this.n++; const K = this.k, V = this.v;
    while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = key; V[i] = val;
  };
  Heap.prototype.pop = function () { // returns val; key in this.top
    const K = this.k, V = this.v, rv = V[0]; this.top = K[0];
    const n = --this.n; if (n > 0) {
      const key = K[n], val = V[n]; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= key) break; K[i] = K[c]; V[i] = V[c]; i = c; }
      K[i] = key; V[i] = val;
    }
    return rv;
  };
  Grid.prototype.field = function (targets) { // targets: [x, z, initialCost?]
    const cols = this.cols, rows = this.rows, n = cols * rows, bl = this.blocked, cost = this.cost;
    const dist = new Float32Array(n).fill(Infinity);
    const h = new Heap(4096);
    for (const t of targets) { const k = this.nearestFree(t[0], t[1]), d0 = t[2] || 0; if (k >= 0 && d0 < dist[k]) { dist[k] = d0; h.push(d0, k); } }
    while (h.n) {
      const k = h.pop(), d = h.top; if (d > dist[k] + 1e-4) continue;
      const i = k % cols, j = (k / cols) | 0;
      for (let q = 0; q < 8; q++) {
        const nb = NB[q], ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
        const kk = jj * cols + ii; if (bl[kk]) continue;
        if (q > 3 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
        const nd = d + nb[2] * cost[kk]; if (nd < dist[kk] - 1e-4) { dist[kk] = nd; h.push(nd, kk); }
      }
    }
    // direction per cell
    const dir = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      if (bl[k] || dist[k] === Infinity) continue;
      const i = k % cols, j = (k / cols) | 0; let best = dist[k], bx = 0, bz = 0;
      for (let q = 0; q < 8; q++) {
        const nb = NB[q], ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
        const kk = jj * cols + ii; if (bl[kk]) continue; if (q > 3 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
        if (dist[kk] < best) { best = dist[kk]; bx = nb[0]; bz = nb[1]; }
      }
      const l = Math.hypot(bx, bz) || 1; dir[2 * k] = bx / l; dir[2 * k + 1] = bz / l;
    }
    return { dist, dir };
  };

  // ---------- analysis: geometry, capacity, spatial warnings ----------
  function avgPartyLen(scn, perRow) {
    // expected footprint using a deterministic sample of parties
    const rnd = mulberry32(99); let tot = 0, pax = 0; const N = 300, P = scn.params;
    for (let i = 0; i < N; i++) { const p = makePartyShape(rnd, P, 1.1, true); const f = formation(p, perRow); tot += f.len + P.gap; pax += p.size; }
    return { len: tot / N, paxPerParty: pax / N };
  }
  function queueCapacity(scn, q, g) {
    const a = avgPartyLen(scn, g.perRow);
    const parties = Math.floor(g.len / a.len);
    return { parties, pax: Math.round(parties * a.paxPerParty), pathLen: g.len, perRow: g.perRow };
  }
  function analyze(scnIn) {
    const scn = normalize(scnIn), P = scn.params, warnings = [];
    const geo = {}, caps = {};
    for (const q of scn.queues) { geo[q.id] = queueGeometry(q); caps[q.id] = queueCapacity(scn, q, geo[q.id]); }
    const objs = [];
    for (const q of scn.queues) objs.push({ id: q.id, name: 'Queue ' + (q.name || q.id), o: q, r: queueRect(q), kind: 'queue' });
    for (const c of scn.counters) objs.push({ id: c.id, name: 'Counter ' + (c.name || c.id), o: c, r: counterRect(c), kind: 'counter' });
    for (const k of scn.kiosks) objs.push({ id: k.id, name: 'Kiosk ' + (k.name || k.id), o: k, r: kioskRect(k), kind: 'kiosk' });
    for (const o of scn.objects || []) objs.push({ id: o.id, name: (o.name || 'Object') + ' ' + o.id, o, r: objectRect(o), kind: 'object' });
    for (const o of scn.stations || []) objs.push({ id: o.id, name: o.name || o.id, o, r: stationRect(o), kind: 'station' });
    for (const o of scn.venues || []) objs.push({ id: o.id, name: o.name || o.id, o, r: venueRect(o), kind: 'venue' });
    for (const o of scn.connectors || []) objs.push({ id: o.id, name: o.name || o.id, o, r: connectorRect(o), kind: 'connector' });
    const W = scn.hall.w, D = scn.hall.d;
    const polys = objs.map(ob => rectCorners(ob.o, ob.r));
    objs.forEach((ob, i) => { for (const c of polys[i]) if (c[0] < -0.05 || c[1] < -0.05 || c[0] > W + 0.05 || c[1] > D + 0.05) { warnings.push({ level: 'error', ids: [ob.id], msg: ob.name + ' is outside the hall' }); break; } });
    const LB = {}; for (const L of scn.levels || []) LB[L.id] = L.bounds;
    objs.forEach((ob, i) => {
      const lvs = ob.kind === 'connector' ? [ob.o.from, ob.o.to] : [lvOf(ob.o)];
      for (const lv of lvs) { const B = LB[lv]; if (!B) continue; if (polys[i].some(c => c[0] < B.x0 - 0.05 || c[1] < B.z0 - 0.05 || c[0] > B.x1 + 0.05 || c[1] > B.z1 + 0.05)) { const L = scn.levels.find(l => l.id === lv); warnings.push({ level: 'error', ids: [ob.id], msg: ob.name + ' sticks out of ' + (L.name || lv) }); break; } }
    });
    for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) {
      const a = objs[i], b = objs[j];
      if (a.kind !== 'queue' && b.kind !== 'queue') continue; // counter rows/kiosk banks sit side by side by design
      const la = a.kind === 'connector' ? [a.o.from, a.o.to] : [lvOf(a.o)], lb = b.kind === 'connector' ? [b.o.from, b.o.to] : [lvOf(b.o)];
      if (!la.some(x => lb.indexOf(x) >= 0)) continue; // different floors
      const d = polyDist(polys[i], polys[j]);
      if (d < 0.01) warnings.push({ level: 'error', ids: [a.id, b.id], msg: a.name + ' overlaps ' + b.name });
      else if (a.kind === 'queue' && b.kind === 'queue' && d < P.minAisle) warnings.push({ level: 'warn', ids: [a.id, b.id], msg: 'Aisle between ' + a.name + ' and ' + b.name + ' is ' + d.toFixed(1) + ' m (min ' + P.minAisle + ' m)' });
    }
    for (const w of scn.walls || []) for (const q of scn.queues) {
      if (lvOf(w) !== lvOf(q)) continue; const poly = rectCorners(q, queueRect(q));
      let hit = false; for (let k = 1; k < w.points.length && !hit; k++) for (let e = 0; e < 4 && !hit; e++) if (segX(w.points[k - 1], w.points[k], poly[e], poly[(e + 1) % 4]) || inPoly(w.points[k], poly)) hit = true;
      if (hit) warnings.push({ level: 'error', ids: [q.id, w.id], msg: 'A wall runs through queue ' + (q.name || q.id) });
    }
    for (const q of scn.queues) {
      if (q.w < 0.9 && P.trolleyShare > 0) warnings.push({ level: 'warn', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ': lanes ' + q.w + ' m wide are too narrow for trolleys (≥ 0.9 m)' });
      if (!q.targets || !q.targets.length) warnings.push({ level: 'error', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ' has no counters or kiosks assigned' });
      for (const t of q.targets || []) {
        const c = scn.counters.find(x => x.id === t), k = scn.kiosks.find(x => x.id === t), sn = (scn.stations || []).find(x => x.id === t);
        const pk = c ? (c.mode === 'closed' ? q.kind : c.mode) : k ? 'kiosk' : sn ? PKIND(sn.kind) : null;
        if (pk && pk !== q.kind) warnings.push({ level: 'warn', ids: [q.id, t], msg: 'Queue ' + (q.name || q.id) + ' (' + (KIND_NAMES[q.kind] || q.kind) + ') feeds ' + ((c || k || sn).name || t) + ', which is ' + (KIND_NAMES[pk] || pk) });
      }
    }
    for (const g of (scn.stations || []).filter(o => o.kind === 'gate')) if (!scn.queues.some(q => q.kind === 'board' && (q.targets || []).includes(g.id))) warnings.push({ level: 'error', ids: [g.id], msg: 'Gate ' + g.name + ' has no boarding queue' });
    for (const z of scn.zones || []) for (const g of (scn.stations || []).filter(o => o.kind === 'gate')) void 0;
    if ((scn.flights || []).some(f => !f.schengen) && !(scn.stations || []).some(o => o.kind === 'passport' || o.kind === 'passport-eu' || o.kind === 'egate')) warnings.push({ level: 'warn', ids: [], msg: 'Non-Schengen flights but no passport control in the layout' });
    // reachability, level by level: from the entrance, or from where stairs, escalators and lifts arrive
    const grids = {};
    for (const L of scn.levels) grids[L.id] = new Grid(scn, { level: L.id });
    if (!scn.entrances.length) warnings.push({ level: 'error', ids: [], msg: 'No entrance defined' });
    for (const L of scn.levels) {
      const gp = new Grid(scn, { level: L.id, passStations: true }), src = [];
      for (const e of scn.entrances) if (lvOf(e) === L.id) src.push(entrancePoint(e, scn, 0.5));
      for (const c of scn.connectors) { if (c.active === false) continue; const pts = connectorPts(c); if (c.to === L.id) src.push(pts[1]); if (c.from === L.id && c.kind !== 'escalator') src.push(pts[0]); if (c.from === L.id && c.kind === 'escalator' && c.dir === 'down') src.push(pts[0]); }
      if (!src.length) { if (scn.queues.some(q => lvOf(q) === L.id)) warnings.push({ level: 'error', ids: [], msg: (L.name || L.id) + ' has no entrance and no stairs, escalator or lift arriving' }); continue; }
      const f = gp.field(src);
      for (const q of scn.queues) { if (lvOf(q) !== L.id) continue; const k = gp.idx(geo[q.id].entry[0], geo[q.id].entry[1]); if (k < 0 || gp.blocked[k] || !isFinite(f.dist[k])) warnings.push({ level: 'error', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ': entry cannot be reached' }); }
      for (const v of scn.venues) { if (lvOf(v) !== L.id || v.active === false) continue; const d = venueDoor(v), k = gp.nearestFree(d[0], d[1]); if (k < 0 || !isFinite(f.dist[k])) warnings.push({ level: 'error', ids: [v.id], msg: (v.name || v.id) + ': door cannot be reached' }); }
    }
    for (const c of scn.connectors) if (!scn.levels.some(l => l.id === c.from) || !scn.levels.some(l => l.id === c.to) || c.from === c.to) warnings.push({ level: 'error', ids: [c.id], msg: (c.name || c.id) + ' must link two different floors' });
    return { geo, caps, warnings, grids, grid: grids[scn.levels[0].id] };
  }
  function segDist(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); }
  function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function polyDist(A, B) {
    if (inPoly(A[0], B) || inPoly(B[0], A)) return 0;
    let d = Infinity;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
      d = Math.min(d, segDist(A[i], B[j], B[(j + 1) % B.length]), segDist(B[j], A[i], A[(i + 1) % A.length]));
    }
    // edge intersection check
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segX(A[i], A[(i + 1) % 4], B[j], B[(j + 1) % 4])) return 0;
    return d;
  }
  function segX(a, b, c, d) { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); }
  function entrancePoint(e, scn, f) { const p = tf(e, (f - 0.5) * (e.width || 6), 0); return [Math.min(scn.hall.w - 0.6, Math.max(0.6, p[0])), Math.min(scn.hall.d - 0.6, Math.max(0.6, p[1]))]; }
  function exitPoint(x, scn) { const p = tf(x, 0, 0); return [Math.min(scn.hall.w - 0.4, Math.max(0.4, p[0])), Math.min(scn.hall.d - 0.4, Math.max(0.4, p[1]))]; }

  // ---------- passengers ----------
  function makePartyShape(rnd, P, bagsPerPax, withBags) {
    const gd = P.groupDist; let r = rnd(), size = 1, acc = 0, tot = gd.reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < gd.length; i++) { acc += gd[i] / tot; if (r <= acc) { size = i + 1; break; } size = i + 1; }
    const mem = []; let bags = 0;
    for (let i = 0; i < size; i++) {
      let nb = 0;
      if (withBags) { const kid = size >= 3 && i >= 2; nb = kid ? (rnd() < 0.4 ? 1 : 0) : (rnd() < Math.max(0, bagsPerPax - 1) ? 2 : 1); }
      bags += nb; mem.push({ bags: nb, bp: rnd() < P.backpackShare, cabin: !withBags && rnd() < 0.6 });
    }
    if (withBags && bags === 0) { mem[0].bags = 1; bags = 1; }
    const trolley = withBags && rnd() < P.trolleyShare * (size > 1 ? 1.6 : 0.8);
    return { size, mem, bags, trolley };
  }
  function lognorm(rnd, m, cv) {
    if (!(cv > 0)) return m; const s2 = Math.log(1 + cv * cv), mu = Math.log(m) - s2 / 2;
    const u = Math.max(1e-9, rnd()), v = rnd(); const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return Math.exp(mu + Math.sqrt(s2) * z);
  }
  function gauss(rnd) { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  // ---------- engine ----------
  function Sim(scnIn, opts) {
    opts = opts || {};
    const scn = this.scn = normalize(scnIn);
    const P = this.P = scn.params;
    this.rnd = mulberry32((P.seed | 0) || 1);
    this.batch = !!opts.batch;
    // every person has a body that walks, keeps their distance and holds up their group: part of the model, in every run
    // (detail 'groups' leaves it out for quick screening; the results then differ a little)
    // passenger types: built-in multipliers, overridden by the scenario's (e.g. from the experts' parameter sheet)
    this.PERS = {}; for (const k in PERSONAS) this.PERS[k] = Object.assign({}, PERSONAS[k], ((scn.params || {}).personas || {})[k] || {});
    this.bodiesOn = opts.bodies != null ? !!opts.bodies : (scn.params || {}).detail !== 'groups';
    const A = this.ana = analyze(scn);
    this.grid = A.grid; this.grids = A.grids;
    this.levels = scn.levels; this.lvIndex = {}; this.elev = {}; scn.levels.forEach((l, i) => { this.lvIndex[l.id] = i; this.elev[l.id] = +l.elev || 0; });
    this.airline = {}; scn.airlines.forEach((a, i) => { this.airline[a.code] = Object.assign({ idx: i }, a); });
    // time window
    const stds = scn.flights.map(f => hm(f.std));
    this.flightById = {}; scn.flights.forEach(f => { this.flightById[f.id] = f; });
    this.t0 = stds.length ? Math.min(...scn.flights.map(f => hm(f.std) - (+flightParams(scn, f).ciOpen || P.ciOpen) * 60)) - 15 * 60 : 6 * 3600;
    this.t1 = stds.length ? Math.max(...stds) + 5 * 60 : 12 * 3600;
    for (const f of scn.arrivals) { const fp = flightParams(scn, f), a = hm(f.sta); if (!(a >= 0)) continue; this.t0 = Math.min(this.t0, a + (+fp.arrDoorOpen || 0) * 60 - 5 * 60); this.t1 = Math.max(this.t1, a + ((+fp.bagFirst || 0) + 45) * 60); }
    this.t = this.t0;
    // resources
    this.res = {}; this.servers = [];
    for (const c of scn.counters) {
      const r = { id: c.id, kind: 'counter', o: c, mode: c.mode, airlines: c.airlines || ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
      r.sched = parseHours(c.hours);
      const pts = counterServicePoints(c);
      pts.forEach((p, i) => { const s = { res: r, i, x: p[0], z: p[1], party: null, busy: 0 }; r.servers.push(s); this.servers.push(s); });
      r.lv = lvOf(c); this.res[c.id] = r;
    }
    for (const c of scn.counters) this.res[c.id].pkind = c.mode;
    for (const k of scn.kiosks) {
      const r = { id: k.id, kind: 'kiosk', pkind: 'kiosk', o: k, mode: k.active === false ? 'closed' : 'kiosk', airlines: ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
      r.sched = parseHours(k.hours);
      const p = kioskServicePoint(k); const s = { res: r, i: 0, x: p[0], z: p[1], party: null, busy: 0 }; r.servers.push(s); this.servers.push(s);
      r.lv = lvOf(k); this.res[k.id] = r;
    }
    this.has = {}; this.hasF = { dep: {}, arr: {} };
    for (const o of scn.stations) {
      const r = { id: o.id, kind: 'station', skind: o.kind, pkind: PKIND(o.kind), o, mode: o.active === false ? 'closed' : o.kind, airlines: ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
      r.sched = parseHours(o.hours);
      stationPoints(o).forEach((pt, i) => { const sv = { res: r, i, x: pt.svc[0], z: pt.svc[1], tx: pt.thr[0], tz: pt.thr[1], party: null, busy: 0 }; r.servers.push(sv); this.servers.push(sv); });
      r.lv = lvOf(o); r.flow = flowOf(o); this.res[o.id] = r; if (o.active !== false) { this.has[o.kind] = true; this.hasF[r.flow][o.kind] = true; }
    }
    // flights: boarding timeline and gate assignment
    this.ft = {}; this.gateOf = {}; this.fp = {}; for (const f of scn.flights) this.fp[f.id] = flightParams(scn, f);
    const gates = scn.stations.filter(o => o.kind === 'gate' && o.active !== false);
    const zoneOf = (x, z, lv) => nearestZone(scn.zones.filter(zn => lvOf(zn) === lv), x, z);
    const gateUse = {}; gates.forEach(g => { gateUse[g.id] = []; });
    for (const f of scn.flights.slice().sort((a, b) => hm(a.std) - hm(b.std))) {
      const al = this.fp[f.id], std = hm(f.std);
      const T = { std, start: std - al.boardStart * 60, close: std - al.boardClose * 60, model: al.boardModel, groups: Math.max(1, al.groups | 0), interval: Math.max(0.5, +al.callInterval || 4) * 60, strict: !!al.strict, schengen: f.schengen !== false };
      this.ft[f.id] = T;
      let g = gates.find(x => x.id === f.gate || (f.gate && x.name === f.gate));
      if (!g && gates.length) {
        const want = T.schengen ? 'schengen' : 'nonschengen';
        const fits = gates.filter(x => { const zn = zoneOf(x.x, x.z, lvOf(x)); return !zn || zn.kind === want; });
        const pool = fits.length ? fits : gates;
        g = pool.slice().sort((a, b) => gateUse[a.id].filter(u => u[1] > T.start - 1800 && u[0] < T.close + 600).length - gateUse[b.id].filter(u => u[1] > T.start - 1800 && u[0] < T.close + 600).length || gateUse[a.id].length - gateUse[b.id].length)[0];
      }
      if (g) { this.gateOf[f.id] = g.id; gateUse[g.id].push([T.start - 1800, T.close + 600, f.id]); }
    }
    this.gateFlights = gateUse;
    // check-in desks given out per flight (airlines that check in by flight rather than at shared airline desks)
    this.ciOf = {}; this.allocShort = [];
    { const lastUse = {}, ciF = scn.flights.filter(f => this.fp[f.id].ciAlloc === 'flight').map(f => { const fp = this.fp[f.id], st = hm(f.std); return { f, w0: st - fp.ciOpen * 60, w1: st - fp.ciClose * 60, fp }; }).sort((a, b) => a.w0 - b.w0);
      const pool = scn.counters.filter(c => c.mode === 'manual' && !parseHours(c.hours));
      const busy = (c, w0, w1) => (this.res[c.id].alloc || []).some(a => a[0] < w1 + 900 && a[1] > w0 - 900);
      const byName = t => { t = String(t).trim(); return pool.find(c => c.id === t || String(c.name) === t || String(c.name) === t.replace(/^C/i, '')); };
      for (const x of ciF) {
        const fits = pool.filter(c => acceptsAirline(c.airlines, x.f.airline)); let got = [];
        if (x.fp.ciList) { for (const part of String(x.fp.ciList).split(/[,; ]+/)) { const m = part.match(/^(\D*)(\d+)\s*-\s*\D*(\d+)$/); if (m) { for (let i = +m[2]; i <= +m[3]; i++) { const c = byName(m[1] + i) || byName(String(i)); if (c) got.push(c); } } else { const c = byName(part); if (c) got.push(c); } } }
        else {
          const n = Math.max(1, x.fp.ciDesks | 0), free = fits.map(c => !busy(c, x.w0, x.w1)), prev = lastUse[x.f.airline];
          let bestI = -1, bestS = Infinity;
          for (let i = 0; i + n <= fits.length; i++) { let ok = true; for (let k = 0; k < n; k++) if (!free[i + k]) { ok = false; break; } if (!ok) continue; const sc = prev == null ? i : Math.abs(i - prev); if (sc < bestS) { bestS = sc; bestI = i; } }
          if (bestI >= 0) { got = fits.slice(bestI, bestI + n); lastUse[x.f.airline] = bestI; }
          else { got = fits.filter((c, i) => free[i]).slice(0, n); }
          if (got.length < n) this.allocShort.push({ f: x.f.id, flight: x.f.flight || x.f.id, want: n, got: got.length });
        }
        for (const c of got) (this.res[c.id].alloc || (this.res[c.id].alloc = [])).push([x.w0, x.w1, x.f.id]);
        this.ciOf[x.f.id] = got.map(c => c.id);
      }
    }
    // equipment breakdowns: each machine fails now and then and is repaired; its own random stream, so switching
    // breakdowns on or off does not change who the passengers are
    this.breaks = []; const P0 = this.P;
    for (const sv of this.servers) {
      const r = sv.res, o = r.o, rel = r.kind === 'counter' ? (r.mode === 'sbd') : r.kind === 'kiosk' ? true : !!RELIAB[o.kind];
      if (!rel || P0.breakdowns === false || !(+o.mtbf > 0)) continue;
      sv.rng = mulberry32((((P0.seed | 0) || 1) ^ hashStr(r.id + ':' + sv.i)) >>> 0);
      sv.mtbf = +o.mtbf * 3600; sv.mttr = Math.max(1, +o.mttr || 15) * 60; sv.nextFail = this.t0 - Math.log(1 - sv.rng()) * sv.mtbf;
    }
    this.zones = scn.zones.map(z => ({ o: z, lv: lvOf(z), r: zoneRect(z), peak: 0, peakSeated: 0, now: 0, seatedNow: 0 }));
    this.flightStats = {}; for (const f of scn.flights) this.flightStats[f.id] = { pax: 0, boarded: 0, missed: 0, rejected: 0, first: null, last: null };
    // auto opening windows per airline
    this.win = {};
    for (const f of scn.flights) { const s = hm(f.std), fp = this.fp[f.id]; const w = this.win[f.airline] || (this.win[f.airline] = []); w.push([s - fp.ciOpen * 60, s - fp.ciClose * 60]); }
    // queues
    this.queues = scn.queues.map(q => {
      const g = A.geo[q.id];
      const cap = A.caps[q.id];
      const targets = (q.targets || []).map(t => this.res[t]).filter(Boolean);
      return { id: q.id, o: q, kind: q.kind, g, cap, list: [], overflow: [], maxPax: 0, maxOver: 0, overPaxSec: 0, fullSec: 0, series: [], targets, flow: targets.some(r => r.flow === 'arr') ? 'arr' : 'dep', dispatch: q.dispatch || 'free' };
    });
    this.qById = {}; this.queues.forEach(q => { this.qById[q.id] = q; q.alloc = q.targets.some(r => r.alloc); });
    // exit paths: the way people should take after a desk, kiosk or unit (behind the desks, round a queue, to the corridor)
    this.exitPaths = {}; for (const w of scn.paths || []) for (const u of w.units || []) (this.exitPaths[u] || (this.exitPaths[u] = [])).push({ id: w.id, pts: w.points.map(p => [+p[0], +p[1]]), lv: lvOf(w), next: w.next || '', follow: w.follow, leave: w.leave });
    this.pathStat = {}; for (const w of scn.paths || []) this.pathStat[w.id] = { id: w.id, name: w.name || w.id, offered: 0, followed: 0, shortcut: 0, leftEarly: 0 };
    // stairs, escalators, lifts
    this.conns = scn.connectors.filter(c => c.active !== false && this.grids[c.from] && this.grids[c.to] && c.from !== c.to).map(c => ({ o: c, pts: connectorPts(c), wait: { up: [], down: [] }, next: { up: 0, down: 0 }, dep: { up: this.t0, down: this.t0 + (c.cycle || 0) / 2 }, riders: { up: 0, down: 0 }, waits: [] }));
    // flow fields (computed on first use, per floor, and separately for people who must take a lift)
    const firstLv = scn.levels[0].id;
    this.exitLv = scn.exits.length ? lvOf(scn.exits[0]) : firstLv;
    const exD = scn.exits.filter(x => x.flow !== 'arr'), exA = scn.exits.filter(x => x.flow !== 'dep');
    const exitsD = exD.length ? exD : scn.exits, exitsA = exA.length ? exA : scn.exits;
    if (exitsD.length) this.exitLv = lvOf(exitsD[0]);
    this.exitPts = exitsD.filter(x => lvOf(x) === this.exitLv).map(x => exitPoint(x, scn));
    this.fieldExit = this.mkF(this.exitLv, this.exitPts);
    this.arrExitLv = exitsA.length ? lvOf(exitsA[0]) : this.exitLv;
    this.arrExitPts = exitsA.filter(x => lvOf(x) === this.arrExitLv).map(x => exitPoint(x, scn));
    this.fieldArrExit = this.arrExitPts.length ? this.mkF(this.arrExitLv, this.arrExitPts) : this.fieldExit;
    this.entLv = scn.entrances.length ? lvOf(scn.entrances[0]) : firstLv;
    this.entPts = []; for (const e of scn.entrances) if (lvOf(e) === this.entLv) for (const f of [0.25, 0.5, 0.75]) this.entPts.push(entrancePoint(e, scn, f));
    this.fieldEnt = this.entPts.length ? this.mkF(this.entLv, this.entPts) : this.fieldExit;
    this.seats = []; for (const o of scn.objects || []) if (o.type === 'bench') benchSeats(o).forEach((sp, i, arr) => { const st = { x: sp[0], z: sp[1], lv: lvOf(o), o, i, by: null }; if (i > 0) { st.prev = this.seats[this.seats.length - 1]; st.prev.next = st; } this.seats.push(st); });
    this.esc = { total: 0, peak: 0 };
    this.queues.forEach(q => { q.lv = lvOf(q.o); q.field = this.mkF(q.lv, [q.g.entry]); });
    // shops, restaurants, toilets, lounges
    this.venues = scn.venues.filter(v => v.active !== false).map(v => { const door = venueDoor(v); return { o: v, kind: v.kind, lv: lvOf(v), door, inF: 0, inM: 0, peakF: 0, peakM: 0, waitsF: [], waitsM: [], inside: 0, peak: 0, visits: 0, spend: 0, full: 0, queue: [], waits: [], field: this.mkF(lvOf(v), [door]), sched: parseHours(v.hours) }; });
    // demand
    this.setupArrivals(); this.setupMeeting();
    this.arrivals = this.buildArrivals().concat(this.buildArrivingPax()).sort((a, b) => a.t - b.t);
    this.ai = 0;
    this.active = []; this.done = []; this.nextId = 1;
    this.samples = { t: [], hall: [], esc: [], landside: [], checks: [], airside: [], arrivals: [], welcomers: [], queues: {} };
    this.queues.forEach(q => { this.samples.queues[q.id] = { pax: [], over: [] }; });
    this.lastSample = -1e9; this.lastComfort = -1e9;
    // comfort
    this.comf = { qSamples: 0, qViol: 0, hSamples: 0, hViol: 0, nearSum: 0 };
    this.dcell = 2; this.dcols = Math.ceil(scn.hall.w / 2); this.drows = Math.ceil(scn.hall.d / 2);
    this.occ = new Float32Array(this.dcols * this.drows); this.over = new Float32Array(this.dcols * this.drows); this.dmax = new Float32Array(this.dcols * this.drows);
    this.hashCell = 2; this.hcols = Math.ceil(scn.hall.w / 2) + 1; this.hrows = Math.ceil(scn.hall.d / 2) + 1;
    this.hhead = new Int32Array(this.hcols * this.hrows * scn.levels.length);
    this.dlv = this.dcols * this.drows;
    this.occ = new Float32Array(this.dlv * scn.levels.length); this.over = new Float32Array(this.dlv * scn.levels.length); this.dmax = new Float32Array(this.dlv * scn.levels.length);
    this.events = [];
  }

  Sim.prototype.G = function (lv) { return this.grids[lv] || this.grid; };
  Sim.prototype.connTime = function (c) { const o = c.o; return o.kind === 'lift' ? o.cycle * 0.5 + 15 : o.len / (o.speed || 0.5) + o.headway * 2; };
  // a target's flow field on every floor: the target floor directly, other floors through the connectors that lead towards it
  Sim.prototype.mkF = function (lv, pts) { return { lv, pts, cache: {} }; };
  Sim.prototype.buildF = function (F, v) {
    const out = { f: {}, portals: {} }, L = this.levels.map(l => l.id);
    out.f[F.lv] = this.G(F.lv).field(F.pts);
    if (L.length > 1) {
      const done = new Set([F.lv]);
      for (let it = 0; it < L.length; it++) for (const A of L) {
        if (done.has(A)) continue;
        const seeds = [], portals = [];
        for (const c of this.conns) {
          if (v === 'lift' && c.o.kind !== 'lift') continue;
          for (const dir of ['up', 'down']) {
            const fromLv = dir === 'up' ? c.o.from : c.o.to, toLv = dir === 'up' ? c.o.to : c.o.from;
            if (fromLv !== A || !done.has(toLv)) continue;
            if (c.o.kind === 'escalator' && c.o.dir !== dir) continue;
            const entry = dir === 'up' ? c.pts[0] : c.pts[1], exit = dir === 'up' ? c.pts[1] : c.pts[0];
            const gB = this.G(toLv), kb = gB.nearestFree(exit[0], exit[1]), fB = out.f[toLv]; if (kb < 0 || !(fB.dist[kb] < Infinity)) continue;
            const seed = fB.dist[kb] + this.connTime(c) * this.P.walkSpeed / CELL;
            seeds.push([entry[0], entry[1], seed]); portals.push({ c, dir, entry, exit, toLv, seed });
          }
        }
        if (seeds.length) { out.f[A] = this.G(A).field(seeds); out.portals[A] = portals; done.add(A); }
      }
    }
    F.cache[v] = out; if (L.length === 1) F.cache.std = F.cache.lift = out;
    return out;
  };
  Sim.prototype.fld = function (F, p) { if (!F) return null; const v = p.liftOnly ? 'lift' : 'std'; const c = F.cache[v] || this.buildF(F, v); return c.f[p.lv] || null; };
  Sim.prototype.portalsOf = function (F, p) { if (!F || this.levels.length < 2) return null; const v = p.liftOnly ? 'lift' : 'std'; const c = F.cache[v] || this.buildF(F, v); return c.portals[p.lv] || null; };

  Sim.prototype.buildArrivals = function () {
    const scn = this.scn, P = this.P, rnd = this.rnd, out = [];
    for (const f of scn.flights) {
      if (!this.airline[f.airline]) continue; const al = this.fp[f.id];
      const std = hm(f.std); let left = Math.round(flightPax(scn, f) * (P.demandScale || 1));
      while (left > 0) {
        const bagless = rnd() < (al.bagless || 0);
        const shape = makePartyShape(rnd, P, al.bagsPerPax || 1, !bagless);
        if (shape.size > left) { shape.size = left; shape.mem = shape.mem.slice(0, left); shape.bags = shape.mem.reduce((a, m) => a + m.bags, 0); if (!bagless && shape.bags === 0) { shape.mem[0].bags = 1; shape.bags = 1; } }
        left -= shape.size;
        let before = al.showMean + al.showSd * gauss(rnd);
        const needBP = bagless && rnd() < (al.bpShare || 0);
        before = Math.max(bagless && !needBP ? al.boardClose + 20 : al.ciClose + 3, Math.min(al.ciOpen + 10, before));
        let route;
        if (bagless) route = needBP ? ['bp'] : [];
        else if (al.sbd && rnd() < (al.sbdShare || 0)) route = rnd() < (al.etagShare || 0) ? ['sbd'] : ['kiosk', 'sbd'];
        else route = ['manual'];
        const etag = route.length === 1 && route[0] === 'sbd';
        const H = this.hasF.dep;
        if (H.apv) route.push('apv');
        if (H.security) route.push('security');
        if (f.schengen === false && (H.egate || H.passport || H['passport-eu'])) route.push('passport');
        if (this.gateOf[f.id]) route.push('wait', 'board');
        const eu = rnd() < (al.euShare != null ? al.euShare : 0.7);
        const T = this.ft[f.id];
        const group = !T || T.model === 'free' ? 0 : (rnd() < (al.priorityShare || 0) ? 0 : 1 + Math.floor(rnd() * T.groups));
        out.push({ t: std - before * 60, f: f.id, al: f.airline, shape, route, etag, eu, egate: eu && rnd() < (P.egateShare || 0), group, ignorer: rnd() < (al.ignoreShare || 0), react2: rnd(),
          lounge: rnd() < (al.loungeShare || 0), persona: null, prm: rnd() < (P.prmShare || 0), liftPref: rnd() < (P.liftShare || 0), vr: [rnd(), rnd(), rnd(), rnd()],
          speed: (1 - 0.15 * (shape.trolley ? 1 : 0) - 0.08 * (shape.size > 2 ? 1 : 0)) * P.walkSpeed * (0.85 + 0.3 * rnd()), react: rnd() });
        const a0 = out[out.length - 1]; a0.persona = this.pickPersona(a0);
        if (this.flightStats[f.id]) this.flightStats[f.id].pax += shape.size;
      }
    }
    out.sort((a, b) => a.t - b.t);
    return out;
  };

  // ---------------------------------------------------------------- arrivals
  // a point on the edge of a w×d rectangle, t metres along it clockwise from the back-left corner; with its outward normal
  function rectPerim(hw, hd, t) {
    const a = 2 * hw, b = 2 * hd; t = ((t % (2 * (a + b))) + 2 * (a + b)) % (2 * (a + b));
    if (t < a) return [-hw + t, -hd, 0, -1]; t -= a;
    if (t < b) return [hw, -hd + t, 1, 0]; t -= b;
    if (t < a) return [hw - t, hd, 0, 1]; t -= a;
    return [-hw, hd - t, -1, 0];
  }
  Sim.prototype.setupArrivals = function () {
    const scn = this.scn;
    this.doors = scn.stations.filter(o => o.kind === 'arrdoor' && o.active !== false);
    this.carousels = scn.stations.filter(o => o.kind === 'carousel' && o.active !== false).map(o => {
      const lv = lvOf(o), g = this.G(lv), slots = [];
      // standing spots round the belt: a first row 0.7 m from its edge and a second row behind
      for (const [ring, off] of [[0, 0.7], [1, 1.45]]) {
        const hw = o.w / 2 + off, hd = o.d / 2 + off, per = 4 * (hw + hd), n = Math.floor(per / 0.75);
        for (let i = 0; i < n; i++) { const pt = rectPerim(hw, hd, (i + 0.5) * per / n), w = tf(o, pt[0], pt[1]); if (!g.isBlocked(w[0], w[1])) slots.push({ x: w[0], z: w[1], ring, by: null }); }
      }
      return { o, lv, slots, field: this.mkF(lv, slots.filter(sl => sl.ring === 0).map(sl => [sl.x, sl.z])), flights: [], bags: 0, now: 0, peak: 0, waits: [], maxFlights: 0 };
    });
    this.carById = {}; this.carousels.forEach(c => { this.carById[c.o.id] = c; });
    this.arrStats = {}; this.carOf = {}; this.doorOf = {};
    this.greet = { total: 0, met: 0, waits: [], peak: 0 };
  };
  Sim.prototype.setupMeeting = function () { // after the exits are known
    this.meetZones = this.scn.zones.filter(z => z.kind === 'meet' && lvOf(z) === this.arrExitLv);
    const pts = []; for (const z of this.meetZones) for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) pts.push(tf(z, i * z.w / 5, j * z.d / 3));
    this.meetField = this.mkF(this.arrExitLv, pts.length ? pts : this.arrExitPts.map(e => [e[0], e[1] - 4]));
  };
  Sim.prototype.buildArrivingPax = function () {
    const scn = this.scn, P = this.P, rnd = this.rnd, out = [], H = this.hasF.arr;
    const doorUse = {}; this.doors.forEach(d => { doorUse[d.id] = []; });
    const carUse = {}; this.carousels.forEach(c => { carUse[c.o.id] = []; });
    const bagsByCar = {};
    for (const f of scn.arrivals.slice().sort((a, b) => hm(a.sta) - hm(b.sta))) {
      const fp = flightParams(scn, f), sta = hm(f.sta); if (!(sta >= 0)) continue;
      const sch = f.schengen !== false, open = sta + (+fp.arrDoorOpen || 0) * 60, al = this.airline[f.airline] || {};
      // where they get off: the flight's own door, else the least busy door on the right side of the border
      let door = this.doors.find(d => d.id === f.door || (f.door && d.name === f.door));
      if (!door && this.doors.length) {
        const want = sch ? 'schengen' : 'nonschengen', fits = this.doors.filter(d => (d.area || 'any') === want || d.area === 'any'), pool = fits.length ? fits : this.doors;
        const busy = d => doorUse[d.id].filter(u => Math.abs(u - open) < 1800).length;
        door = pool.slice().sort((a, b) => busy(a) - busy(b) || doorUse[a.id].length - doorUse[b.id].length)[0];
      }
      const st = this.arrStats[f.id] = { pax: 0, sta, open, door: door ? door.id : null, carousel: null, bags: 0, firstBag: null, lastBag: null, firstOut: null, lastOut: null, times: [], bagWaits: [], customs: 0 };
      if (!door) continue; // nowhere for them to get off
      doorUse[door.id].push(open); this.doorOf[f.id] = door.id;
      const total = Math.round(flightPax(scn, f) * (P.demandScale || 1)), rate = Math.max(1, +fp.deboardRate || 18) / 60;
      let left = total, cum = 0; const parties = [];
      while (left > 0) {
        const withBags = rnd() < (+fp.arrBagShare || 0);
        const shape = makePartyShape(rnd, P, +fp.arrBagsPerPax || 1.1, withBags);
        if (shape.size > left) { shape.size = left; shape.mem = shape.mem.slice(0, left); shape.bags = shape.mem.reduce((a, m) => a + m.bags, 0); if (withBags && !shape.bags) { shape.mem[0].bags = 1; shape.bags = 1; } }
        left -= shape.size;
        const t = open + (cum + shape.size / 2) / rate + rnd() * 3; cum += shape.size;
        const eu = rnd() < (al.euShare != null ? al.euShare : 0.7);
        const route = [];
        if (!sch) { if (H.egate || H.passport || H['passport-eu']) route.push('passport'); } else if (H.oneway) route.push('oneway');
        if (shape.bags > 0 && this.carousels.length) route.push('claim');
        if (H.customs && rnd() < (+fp.customsShare || 0)) route.push('customs');
        parties.push({ t, arr: true, f: f.id, al: f.airline, shape, route, eu, egate: eu && rnd() < (P.egateShare || 0), door, vr: [rnd(), rnd(), rnd(), rnd()], react: rnd(),
          speed: (1 - 0.08 * (shape.size > 2 ? 1 : 0)) * P.walkSpeed * (0.85 + 0.3 * rnd()), bagReady: 0, car: null });
        st.pax += shape.size;
      }
      // remote stand: passengers come in by bus, a busload at a time
      if (door.mode === 'bus') {
        const cap = P.busCap || 60, ride = (P.busRide || 4) * 60; let load = 0, batch = [], lastArrive = -Infinity;
        const flush = () => { if (!batch.length) return; const dep = Math.max(batch[batch.length - 1].t, lastArrive - ride + (P.busGap || 2) * 60); const arrive = dep + ride; batch.forEach((b, i) => { b.t = arrive + i * 2 + rnd() * 2; }); lastArrive = arrive; batch = []; load = 0; };
        for (const b of parties) { if (load + b.shape.size > cap) flush(); batch.push(b); load += b.shape.size; }
        flush();
      }
      // checked bags: one carousel per flight; bags come off the aircraft at the unload rate, in random order
      const nb = parties.reduce((a, b) => a + b.shape.bags, 0); st.bags = nb;
      if (nb > 0 && this.carousels.length) {
        const fb = sta + (+fp.bagFirst || 0) * 60, unload = Math.max(1, +fp.unloadRate || 25), lb = fb + nb / unload * 60;
        let car = this.carById[f.carousel] || this.carousels.find(c => f.carousel && c.o.name === f.carousel);
        if (!car) {
          const over = c => carUse[c.o.id].filter(u => u[1] > fb && u[0] < lb + 900).length;
          const ok = this.carousels.filter(c => over(c) < Math.max(1, c.o.maxFlights || 2)), pool = ok.length ? ok : this.carousels;
          car = pool.slice().sort((a, b) => over(a) - over(b) || carUse[a.o.id].length - carUse[b.o.id].length)[0];
        }
        carUse[car.o.id].push([fb, lb + 900, f.id]); this.carOf[f.id] = car.o.id; st.carousel = car.o.id; car.flights.push(f.id);
        const tokens = []; parties.forEach(b => { b.car = car.o.id; for (let i = 0; i < b.shape.bags; i++) tokens.push(b); });
        for (let i = tokens.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const tmp = tokens[i]; tokens[i] = tokens[j]; tokens[j] = tmp; }
        const L = bagsByCar[car.o.id] || (bagsByCar[car.o.id] = []);
        tokens.forEach((b, i) => L.push({ u: fb + i * 60 / unload, b, st }));
      }
      for (const b of parties) out.push(b);
    }
    // each carousel takes bags from every flight on it, one after another at its own feed rate
    for (const id in bagsByCar) {
      const car = this.carById[id], gap = 60 / Math.max(1, car.o.feedRate || 22); let clock = -Infinity;
      for (const bag of bagsByCar[id].sort((a, b) => a.u - b.u)) {
        const t = Math.max(bag.u, clock); clock = t + gap; car.bags++;
        bag.b.bagReady = Math.max(bag.b.bagReady, t);
        if (bag.st.firstBag == null || t < bag.st.firstBag) bag.st.firstBag = t; if (bag.st.lastBag == null || t > bag.st.lastBag) bag.st.lastBag = t;
      }
      // the most flights on this belt at the same moment
      const ev = []; for (const f of car.flights) { const s2 = this.arrStats[f]; ev.push([s2.firstBag, 1], [s2.lastBag + 600, -1]); } ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let n = 0; for (const e of ev) { n += e[1]; car.maxFlights = Math.max(car.maxFlights, n); }
    }
    // welcomers: friends and family who come to meet a party, timed by when they expect them out (from the arrivals board)
    const greeters = [];
    if (this.arrExitPts.length) for (const b of out) {
      const f = scn.arrivals.find(x => x.id === b.f), fp = flightParams(scn, f);
      if (rnd() >= (+fp.meetShare || 0)) continue;
      const expect = b.t + 6 * 60 + (b.route.includes('passport') ? 8 * 60 : 0) + (b.bagReady ? Math.max(0, b.bagReady - b.t) + 2 * 60 : 0);
      let n = 1; while (n < (P.meetMax | 0) && rnd() < 0.35) n++;
      const m = { p: null, g: null }; b.meet = m;
      greeters.push({ t: expect - 60 * ((P.meetEarlyMin || 0) + ((P.meetEarlyMax || 0) - (P.meetEarlyMin || 0)) * rnd()), greeter: true, arr: true, meet: m, f: b.f, al: b.al, size: n, react: rnd(), speed: P.walkSpeed * (0.85 + 0.3 * rnd()), vr: [rnd(), rnd(), rnd(), rnd()] });
    }
    return out.concat(greeters);
  };
  Sim.prototype.spawnArr = function (a) {
    const d = a.door, lv = lvOf(d), rnd = this.rnd, sp = tf(d, (rnd() - 0.5) * 0.7 * d.w, d.d / 2 + 0.8), h0 = tf(d, 0, 1), h1 = tf(d, 0, 0);
    const mem = a.shape.mem.map(m => ({ bags: 0, bp: m.bp, cabin: m.bags ? rnd() < 0.4 : rnd() < 0.7, claim: m.bags }));
    const p = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, arr: true, f: a.f, al: a.al, size: a.shape.size, mem, bags: 0, claimBags: a.shape.bags, trolley: false, route: a.route.slice(), stage: -1, speed: a.speed, react: a.react,
      eu: a.eu, egate: a.egate, group: 0, ignorer: false, react2: 0, x: sp[0], z: sp[1], vx: 0, vz: 0, hx: h0[0] - h1[0], hz: h0[1] - h1[1], state: 'walk', tArr: this.t, rec: [], failed: false, near: 9,
      lounge: false, prm: false, liftPref: false, liftOnly: false, vr: a.vr, lv, elev: this.elev[lv] || 0, bagReady: a.bagReady, car: a.car });
    p.li = this.lvIndex[p.lv] || 0; p.formF = formation(p, 2);
    if (a.meet) { p.meet = a.meet; a.meet.p = p; }
    this.assignSex(p); this.active.push(p); this.nextStage(p);
  };
  Sim.prototype.spawnGreeter = function (a) {
    const rnd = this.rnd, e = this.arrExitPts[Math.floor(rnd() * this.arrExitPts.length)], lv = this.arrExitLv;
    const mem = []; for (let i = 0; i < a.size; i++) mem.push({ bags: 0, bp: false, cabin: false });
    const p = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, greeter: true, arr: true, meet: a.meet, f: a.f, al: a.al, size: a.size, mem, bags: 0, trolley: false, route: [], stage: 0, speed: a.speed, react: a.react, x: e[0] + (rnd() - 0.5) * 2, z: e[1], vx: 0, vz: 0, hx: 0, hz: -1,
      state: 'walk', tArr: this.t, rec: [], near: 9, lv, li: this.lvIndex[lv] || 0, elev: this.elev[lv] || 0, vr: a.vr, liftOnly: false });
    p.formF = formation(p, 2); a.meet.g = p; this.assignSex(p);
    p.spot = this.meetSpot(); p.spotLv = lv; p.goal = 'gspot';
    this.active.push(p); this.greet.total += p.size;
  };
  // somewhere to stand in the meeting area (a waiting area marked "Welcomers"), else just inside the arrivals exit
  Sim.prototype.meetSpot = function () {
    const rnd = this.rnd, g = this.G(this.arrExitLv);
    for (let k = 0; k < 30; k++) {
      let pt;
      if (this.meetZones.length) { const z = this.meetZones[Math.floor(rnd() * this.meetZones.length)]; pt = tf(z, (rnd() - 0.5) * (z.w - 1), (rnd() - 0.5) * (z.d - 1)); }
      else { const e = this.arrExitPts[Math.floor(rnd() * this.arrExitPts.length)]; pt = [e[0] + (rnd() - 0.5) * 10, e[1] - 3 - rnd() * 6]; }
      if (!g.isBlocked(pt[0], pt[1]) && (k > 20 || edgeScore(g.edgeDist(pt[0], pt[1])) < 1 || rnd() < 0.25)) return pt;
    }
    return this.arrExitPts[0];
  };
  Sim.prototype.stepAwait = function (p) {
    const m = p.meet;
    if (p.greeter) { if (m.p && m.p.state === 'gone') { p.goal = 'exit'; p.state = 'walk'; } return; } // their party already left
    if (m.g && m.g.state === 'await') { p.goal = 'meet'; p.state = 'walk'; return; }
    if (this.t - p.awaitT > 20 * 60) { p.goal = 'exit'; p.state = 'walk'; } // nobody came: leave on their own
  };
  Sim.prototype.greetNow = function (p) {
    const g = p.meet.g, P = this.P, until = this.t + 60 * ((P.greetMin || 0) + ((P.greetMax || 0) - (P.greetMin || 0)) * this.rnd());
    for (const q of [p, g]) { q.state = 'greet'; q.until = until; q.vx = q.vz = 0; }
    const dx = g.x - p.x, dz = g.z - p.z, l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l; g.hx = -p.hx; g.hz = -p.hz;
    p.met = true; this.greet.met += p.size; this.greet.waits.push((this.t - (g.tReady || this.t)) / 60);
  };
  Sim.prototype.goClaim = function (p) {
    const c = p.car && this.carById[p.car]; if (!c) return this.nextStage(p);
    let best = null, bd = Infinity;
    for (const sl of c.slots) { if (sl.by) continue; const d = Math.hypot(sl.x - p.x, sl.z - p.z) * 0.35 + sl.ring * 10 + this.rnd() * 9; if (d < bd) { bd = d; best = sl; } } // people spread round the belt, a little biased to the near side
    if (best) best.by = p; else best = c.slots[Math.floor(this.rnd() * c.slots.length)] || { x: c.o.x, z: c.o.z + c.o.d / 2 + 2 };
    p.slot = best; p.spot = [best.x, best.z]; p.spotLv = c.lv; p.nav = c.field; p.goal = 'claim'; p.state = 'walk'; p.q = null; p.claimC = c;
    p.cur = { kind: 'claim', tReq: this.t, arr: true, car: c.o.id };
  };
  Sim.prototype.arriveClaim = function (p) {
    const c = p.claimC; p.state = 'claim'; p.vx = p.vz = 0; p.path = null;
    c.now += p.size; if (c.now > c.peak) c.peak = c.now;
    const dx = c.o.x - p.x, dz = c.o.z - p.z, l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l;
    p.cur.tJoin = this.t; p.cur.tDisp = Math.max(this.t, p.bagReady);
    p.until = p.cur.tDisp + (this.P.pickupSec || 15) * p.claimBags * (0.7 + 0.6 * this.rnd());
  };
  Sim.prototype.pickUpBags = function (p) {
    const c = p.claimC; c.now -= p.size; if (p.slot && p.slot.by === p) p.slot.by = null; p.slot = null;
    for (const m of p.mem) { m.bags = m.claim || 0; if (m.bags) m.cabin = false; }
    p.bags = p.claimBags; p.claimBags = 0; p.trolley = p.bags >= 3 && this.rnd() < 0.5; p.formF = formation(p, 2); p.formQ = null;
    const cur = p.cur; cur.tEnd = this.t; cur.dur = this.t - cur.tDisp; p.rec.push(cur); p.cur = null;
    const w = (cur.tDisp - cur.tJoin) / 60; c.waits.push(w); const st = this.arrStats[p.f]; if (st) st.bagWaits.push(w);
    this.stepOut(p); this.nextStage(p);
  };
  Sim.prototype.arrExit = function (p) {
    p.state = 'gone'; p.tExit = this.t; p.exited = true; this.removed = true; this.done.push(p);
    if (p.greeter) return;
    const st = this.arrStats[p.f]; if (st) { if (st.firstOut == null) st.firstOut = this.t; st.lastOut = this.t; for (let i = 0; i < p.size; i++) st.times.push((this.t - p.tArr) / 60); if (p.rec.some(r => r.kind === 'customs')) st.customs += p.size; }
  };

  Sim.prototype.pickPersona = function (a) {
    const rnd = this.rnd;
    if (a.shape.size >= 3 && rnd() < 0.75) return 'family';
    if (a.lounge && rnd() < 0.7) return 'business';
    const mix = this.P.personaMix || {}; let tot = 0; for (const k in mix) tot += Math.max(0, +mix[k] || 0);
    let r = rnd() * (tot || 1); for (const k in mix) { r -= Math.max(0, +mix[k] || 0); if (r <= 0) return k; }
    return 'leisure';
  };
  // the longer passengers have before boarding, the likelier they go for a coffee, to the shops or to the toilets
  // (a constant chance per hour of waiting, times the persona's appetite; toilets become more pressing the longer since they arrived)
  Sim.prototype.checkNeeds = function (p, hours, max) {
    const P = this.P, per = this.PERS[p.persona] || this.PERS.leisure, T = this.ft[p.f], area = T && T.schengen ? 'schengen' : 'nonschengen', rnd = this.rnd;
    const spare = (this.goTime(p) - this.t) / 60 - 8; if (spare < 6) return [];
    p.need = p.need || {}; const out = [];
    const sinceIn = (this.t - p.tArr) / 3600;
    // toilets are a personal need: each member has their own clock; coffee and shopping are a group decision
    let tRate = 0, who = null;
    if (p.mem && p.size > 1) { for (let m = 0; m < p.size; m++) { const mm = p.mem[m] || {}; const r1 = (P.needToilet || 0) * 0.72 * per.toilet * (0.6 + (this.t - (mm.wc || p.tArr)) / 3600) * (mm.wc ? 0.3 : 1); if (rnd() < 1 - Math.exp(-r1 * hours)) { who = m; tRate = 1e9; break; } } }
    else tRate = (P.needToilet || 0) * per.toilet * (0.6 + sinceIn) * (p.need.toilet ? 0.3 : 1);
    const want = [['toilet', tRate], ['food', (P.needFood || 0) * per.food * (p.need.food ? 0.15 : 1)], ['shop', (P.needShop || 0) * per.shop * (p.need.shop ? 0.25 : 1)]];
    for (let i = want.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = want[i]; want[i] = want[j]; want[j] = t; }
    let budget = spare;
    for (const [k, rate] of want) {
      if (out.length >= max) break;
      if (rnd() >= 1 - Math.exp(-rate * hours)) continue;
      let best = null, bd = Infinity; for (const v of this.venues) { if (v.kind !== k || (v.o.area !== area && v.o.area !== 'any') || !this.venueOpen(v, this.t)) continue; const d = Math.hypot(v.door[0] - p.x, v.door[1] - p.z) + (v.lv === p.lv ? 0 : 40); if (d < bd) { bd = d; best = v; } }
      if (best && budget > best.o.dwellMin + 4) { out.push(best); if (k === 'toilet') p.wcWho = who; p.need[k] = (p.need[k] || 0) + 1; if (k === 'toilet' && who != null && p.mem[who]) p.mem[who].wc = this.t; budget -= (best.o.dwellMin + best.o.dwellMax) / 2 + 3; }
    }
    return out;
  };

  Sim.prototype.isOpen = function (r, t) {
    if (r.mode === 'closed') return false;
    const S = r.sched;
    if (S && !S.bad) {
      if (S.closed) return false;
      if (S.demand) return !!r.dOn;
      for (const w of S.spans) if (t >= w[0] && t <= w[1] && w[2] !== 0) return true;
      return false;
    }
    if (r.alloc) { for (const a of r.alloc) if (t >= a[0] - 5 * 60 && t <= a[1] + 10 * 60) return true; return false; }
    if (r.kind === 'kiosk') return true;
    if (r.kind === 'station') {
      if (r.skind !== 'gate') return true;
      for (const u of this.gateFlights[r.id] || []) if (t >= u[0] && t <= u[1]) return true;
      return false;
    }
    for (const code in this.win) {
      if (!acceptsAirline(r.airlines, code)) continue;
      for (const w of this.win[code]) if (t >= w[0] - 5 * 60 && t <= w[1] + 10 * 60) return true;
    }
    return false;
  };
  Sim.prototype.serves = function (r, code) { return acceptsAirline(r.airlines, code); };
  // a shop, café, toilet or lounge takes people in during its hours (last entry 10 minutes before closing)
  Sim.prototype.venueOpen = function (v, t) {
    const S = v.sched; if (!S || S.bad) return true; if (S.closed) return false; if (S.demand) return true;
    for (const w of S.spans) if (t >= w[0] && t <= w[1] - 600 && w[2] !== 0) return true; return false;
  };
  // how many positions or lanes of a unit are staffed now (a schedule like 05:00-09:00@3 can open fewer than it has)
  Sim.prototype.nOpen = function (r, t) {
    const S = r.sched; if (S && S.spans) for (const w of S.spans) if (t >= w[0] && t <= w[1] && w[2] != null) return Math.min(r.servers.length, w[2]);
    return r.servers.length;
  };
  Sim.prototype.upCount = function (r) { let n = 0; for (const s of r.servers) if (!s.off) n++; return n; };
  // every 5 s: what is open, staffed, broken
  Sim.prototype.tickUnits = function (t, span) {
    const P = this.P;
    for (const id in this.res) {
      const r = this.res[id]; r.openNow = this.isOpen(r, t); const n = r.openNow ? this.nOpen(r, t) : 0;
      for (const sv of r.servers) {
        if (sv.nextFail != null) {
          if (!sv.down && t >= sv.nextFail) { // breaks down
            sv.down = true; sv.upAt = t + lognorm(sv.rng, sv.mttr, 0.5); const ev = { id: r.id, name: r.o.name || r.id, pos: sv.i, kind: r.kind === 'station' ? r.o.kind : r.mode === 'sbd' ? 'sbd' : r.kind, t0: t, t1: sv.upAt, open: r.openNow, helped: 0 }; this.breaks.push(ev); sv.ev = ev;
            const j = sv.party; if (j) { ev.helped++; if (j.state === 'service') { if (j.svcEnd != null) j.svcEnd += P.helpPax; if (j.until != null) j.until += P.helpPax; } else j.help = true; } // staff finish this passenger by hand
          } else if (sv.down && t >= sv.upAt) { sv.down = false; sv.ev = null; sv.nextFail = t - Math.log(1 - sv.rng()) * sv.mtbf; }
        }
        sv.off = !r.openNow || sv.i >= n || !!sv.down;
        if (!sv.off) r.openT += span;
      }
      if (r.alloc && r.openNow) { let cf = null; for (const a of r.alloc) if (t >= a[0] - 300 && t <= a[1] + 600) cf = a[2]; r.curF = cf; } else r.curF = null;
    }
  };
  // units opened on demand: a supervisor opens another lane when the queue grows past the target wait (it takes
  // staffDelay minutes for staff to arrive) and closes one after staffClose quiet minutes; at least one stays open
  Sim.prototype.tickStaff = function (t) {
    const P = this.P;
    for (const q of this.queues) {
      const dem = q.targets.filter(r => r.sched && r.sched.demand && r.mode !== 'closed'); if (!dem.length) continue;
      if (!q.staff) { q.staff = { log: [], pend: null, low: null }; dem[0].dOn = true; q.staff.log.push([t, 1]); }
      const on = dem.filter(r => r.dOn), svc = on.reduce((a, r) => a + r.servers.filter(s => !s.down).length, 0);
      let pax = 0; for (const x of q.list) pax += x.size; for (const x of q.overflow) pax += x.size;
      const tp = (dem[0].o.tPax || 30), wait = pax * tp / Math.max(1, svc) / 60, tgt = (P.targets && (P.targets[q.kind] || P.targets[q.kind.replace('-eu', '')])) || 10;
      const st = q.staff, n0 = on.length;
      if (st.pend && t >= st.pend.at) { st.pend.r.dOn = true; st.pend = null; }
      else if (!st.pend && wait > tgt * 0.7 && on.length < dem.length) { const r = dem.find(x => !x.dOn); st.pend = { r, at: t + P.staffDelay * 60 }; st.low = null; }
      if (!st.pend && wait < tgt * 0.25 && on.length > 1) { if (st.low == null) st.low = t; else if (t - st.low >= P.staffClose * 60) { on[on.length - 1].dOn = false; st.low = t; } }
      else if (wait >= tgt * 0.25) st.low = null;
      const n1 = dem.filter(r => r.dOn).length; if (n1 !== n0) st.log.push([t, n1]);
    }
  };
  // a bag drop bank with nothing working: after a while staff send the people waiting to a staffed counter
  Sim.prototype.tickReroute = function (t) {
    for (const q of this.queues) {
      if (q.kind !== 'sbd' || !(q.list.length || q.overflow.length)) continue;
      if (q.targets.some(r => r.openNow && r.servers.some(s => !s.off))) { q.deadSince = null; continue; }
      if (q.deadSince == null) { q.deadSince = t; continue; }
      if (t - q.deadSince < this.P.sbdGiveUp * 60) continue;
      for (const p of q.list.concat(q.overflow)) { this.removeFromQueue(p); p.route[p.stage] = 'manual'; p.fallback = true; p.rerouted = true; this.rerouted = (this.rerouted || 0) + p.size; p.stage--; this.nextStage(p); }
      q.deadSince = t;
    }
  };

  Sim.prototype.spawn = function (a) {
    if (a.greeter) return this.spawnGreeter(a);
    if (a.arr) return this.spawnArr(a);
    const scn = this.scn, rnd = this.rnd;
    const e = scn.entrances[(rnd() * scn.entrances.length) | 0];
    const sp = e ? entrancePoint(e, scn, 0.15 + 0.7 * rnd()) : [scn.hall.w / 2, scn.hall.d - 1];
    const p = mkParty({
      id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, f: a.f, al: a.al, size: a.shape.size, mem: a.shape.mem, bags: a.shape.bags, trolley: a.shape.trolley,
      route: a.route.slice(), etag: a.etag, stage: -1, speed: a.speed, react: a.react, eu: a.eu, egate: a.egate, group: a.group, ignorer: a.ignorer, react2: a.react2,
      x: sp[0], z: sp[1] - 0.6, vx: 0, vz: -0.5, hx: 0, hz: -1, state: 'walk', tArr: this.t, rec: [], failed: false, near: 9,
      lounge: a.lounge, persona: a.persona, prm: a.prm, liftPref: a.liftPref, vr: a.vr, lv: this.entLv, elev: this.elev[this.entLv] || 0
    });
    p.liftOnly = !!(p.trolley || p.prm || p.liftPref); p.li = this.lvIndex[p.lv] || 0; this.assignSex(p);
    // each person walks at their own pace when alone; together the group goes at the pace of its slowest
    if (p.mem) for (let m = 0; m < p.size; m++) if (p.mem[m]) p.mem[m].spd = p.speed * (m === p.size - 1 ? 1 : 1 + 0.18 * ((hashStr(p.id + '.' + m) % 1000) / 1000));
    p.formF = formation(p, 2);
    this.active.push(p);
    if (p.persona) this.personaStat(p).pax += p.size;
    this.nextStage(p);
    const P = this.P;
    if (P.escortShare > 0 && this.rnd() < P.escortShare) {
      let n = 1; while (n < (P.escortMax | 0) && this.rnd() < 0.35) n++;
      const mem = []; for (let i = 0; i < n; i++) mem.push({ bags: 0, bp: false });
      const e = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, escort: true, host: p, al: p.al, f: p.f, size: n, mem, bags: 0, trolley: false, route: [], stage: 0, speed: p.speed * (0.95 + 0.1 * this.rnd()), react: this.rnd(),
        x: p.x + (this.rnd() - 0.5) * 1.5, z: p.z + 0.8, vx: 0, vz: -0.5, hx: 0, hz: -1, state: 'walk', goal: 'wait', tArr: this.t, rec: [], near: 9, lv: p.lv, li: p.li, elev: p.elev });
      p.escortP = e;
      e.formF = formation(e, 2); this.assignSex(e);
      this.pickWaitSpot(e);
      this.active.push(e); this.esc.total += n;
    }
  };

  // ---- well-wishers (people accompanying a party, who stay in the hall and leave after the goodbye)
  // is a point clear of every queue's lanes and of the area in front of its entry where spill-over stands?
  Sim.prototype.clearOfQueues = function (x, z, lv, margin) {
    for (const q of this.queues) {
      if (q.lv !== lv) continue;
      if (queueDist(q.o, x, z) < margin) return false;
      const e = q.g.entry, o = q.g.entryOut, ol = Math.hypot(o[0], o[1]) || 1, dx = x - e[0], dz = z - e[1], d = Math.hypot(dx, dz);
      if (d < 7 && (dx * o[0] + dz * o[1]) / ol > d * 0.5) return false;
    }
    return true;
  };
  Sim.prototype.pickWaitSpot = function (e) {
    const h = e.host, rnd = this.rnd;
    if (!this.hostLandside(h)) { e.goal = 'follow'; e.state = 'walk'; this.freeSeat(e); return; }
    const q = h.q; e.wq = q; this.freeSeat(e);
    const ex = q.g.entry;
    // a free bench seat near the queue first, otherwise a clear spot beside it (never in the lanes or the spill-over area)
    let best = null, bd = 16;
    for (const st of this.seats) { if (st.by || st.lv !== e.lv) continue; const d = Math.hypot(st.x - ex[0], st.z - ex[1]); if (d < bd) { bd = d; best = st; } }
    if (best && e.size <= 2) { best.by = e; e.seat = best; e.spot = [best.x, best.z]; e.goal = 'wait'; e.state = 'walk'; return; }
    const g = this.G(e.lv);
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2, r = 3 + rnd() * 6;
      const x = ex[0] + Math.cos(a) * r, z = ex[1] + Math.sin(a) * r;
      if (g.isBlocked(x, z) || !this.clearOfQueues(x, z, e.lv, 1.2)) continue;
      let clash = false; for (const p of this.active) if (p.escort && p !== e && p.spot && Math.hypot(p.spot[0] - x, p.spot[1] - z) < 1.3) { clash = true; break; }
      if (clash) continue;
      if (k < 30 && edgeScore(g.edgeDist(x, z)) > 1.5 && rnd() < 0.8) continue; // they'd rather stand by a wall, pillar or bench than in the open
      e.spot = [x, z]; e.goal = 'wait'; e.state = 'walk'; return;
    }
    e.goal = 'follow'; e.state = 'walk';
  };
  Sim.prototype.hostLandside = function (h) { return h.state !== 'gone' && h.q && h.cur && LANDSIDE[h.cur.kind] && !(h.state === 'walk' && h.goal === 'exit'); };
  Sim.prototype.freeSeat = function (e) { const had = !!e.seat; if (e.seat) { e.seat.by = null; e.seat = null; } e.seated = false; if (had) this.stepOut(e); };
  Sim.prototype.goLeave = function (e) {
    this.freeSeat(e); const pts = this.entPts; const p = pts.length ? pts[(this.rnd() * pts.length) | 0] : [this.scn.hall.w / 2, this.scn.hall.d - 0.6];
    e.spot = p; e.goal = 'leave'; e.state = 'walk'; e.byeUntil = null;
  };
  Sim.prototype.stepLinger = function (e, dt) {
    const h = e.host;
    if (e.byeUntil != null) { if (this.t >= e.byeUntil) this.goLeave(e); }
    else if (h.state === 'gone') this.goLeave(e);
    else if (!this.hostLandside(h)) { this.freeSeat(e); e.goal = 'follow'; e.state = 'walk'; }
    else if (h.q && h.q !== e.wq && h.state === 'walk') this.pickWaitSpot(e);
    const dx = h.x - e.x, dz = h.z - e.z, l = Math.hypot(dx, dz);
    if (l > 0.5 && !e.seated) { e.hx += (dx / l - e.hx) * 0.05; e.hz += (dz / l - e.hz) * 0.05; const n = Math.hypot(e.hx, e.hz) || 1; e.hx /= n; e.hz /= n; }
  };
  Sim.prototype.arriveEscort = function (e) {
    if (e.goal === 'leave') { e.state = 'gone'; e.tExit = this.t; this.removed = true; return; }
    e.state = 'linger'; e.vx = e.vz = 0;
    if (e.seat) { e.seated = true; e.x = e.seat.x; e.z = e.seat.z; const a = (e.seat.o.rot || 0) * DEG; e.hx = Math.sin(a); e.hz = Math.cos(a); }
  };
  // the passenger stops for the goodbye somewhere between the entrance and the first check after landside
  Sim.prototype.checkBye = function (p, fieldDistM) {
    const e = p.escortP; if (!e || e.state === 'gone' || p.byeDone) return false;
    if (p.byeAt == null) {
      const room = Math.max(0, fieldDistM - 4); let minD = 4;
      if (p.q && p.q.overflow.length) minD = 8; // the line spills: say goodbye before reaching the crowd
      p.byeAt = minD + (this.rnd() * this.rnd()) * room; // tends towards the checkpoint
      if (p.byeAt > fieldDistM) p.byeAt = fieldDistM;
    }
    if (fieldDistM > p.byeAt) return false;
    if (Math.hypot(e.x - p.x, e.z - p.z) > 4 && e.lv === p.lv && (p.byeWait || 0) < 60) { p.byeWait = (p.byeWait || 0) + this.P.dt; return false; } // let them catch up
    p.byeDone = true; p.state = 'bye'; p.vx = p.vz = 0;
    p.until = this.t + 60 * (this.P.farewellMin + (this.P.farewellMax - this.P.farewellMin) * this.rnd());
    this.freeSeat(e); e.state = 'linger'; e.byeUntil = p.until; e.vx = e.vz = 0;
    if (!p.byeSpots) this.byes = (this.byes || 0) + 1;
    return true;
  };

  // which queue kinds can serve this stage for this party
  Sim.prototype.stageKinds = function (p, kind) {
    if (kind === 'bp') return ['manual'];
    if (kind === 'passport') {
      if (!p.eu) return ['passport'];
      if (p.egate && !p.egateFailed && this.hasF[p.arr ? 'arr' : 'dep'].egate) return ['egate'];
      return ['passport-eu', 'passport'];
    }
    return [kind];
  };
  Sim.prototype.targetFits = function (r, qkind, p) {
    if (r.pkind !== qkind && !(r.kind === 'counter' && r.mode === 'closed' && qkind === 'manual')) return false;
    if (r.kind === 'counter' && !this.serves(r, p.al)) return false;
    if (r.alloc && !r.alloc.some(a => a[2] === p.f)) return false; // a desk given to other flights
    if (qkind === 'board') return this.gateOf[p.f] === r.id;
    return true;
  };
  Sim.prototype.chooseQueue = function (p, kinds) {
    let best = null, bs = Infinity;
    for (const q of this.queues) {
      if (kinds.indexOf(q.kind) < 0) continue;
      if (q.flow !== (p.arr ? 'arr' : 'dep')) continue;
      if (!acceptsAirline(q.o.airlines, p.al)) continue;
      let open = 0, any = false;
      for (const r of q.targets) {
        if (!this.targetFits(r, q.kind, p)) continue;
        any = true;
        if (q.kind === 'board') open += r.servers.length;
        else if (r.openNow != null && r.openNow) open += this.upCount(r);
        else if (this.isOpen(r, this.t) || this.isOpen(r, this.t + 1200)) open += r.servers.filter(s => !s.down).length;
      }
      if (!any || !open) continue;
      let pax = 0; for (const x of q.list) pax += x.size; for (const x of q.overflow) pax += x.size;
      const score = pax / open * 60 + Math.hypot(q.g.entry[0] - p.x, q.g.entry[1] - p.z) / 1.2;
      if (score < bs) { bs = score; best = q; }
    }
    return best;
  };

  Sim.prototype.nextStage = function (p) {
    p.stage++;
    p.seated = false;
    if (p.stage >= p.route.length) {
      p.state = 'walk'; p.goal = 'exit'; p.q = null; p.cur = null;
      if (p.arr && !p.greeter && p.meet && !p.met) { // someone is here to meet them
        if (p.meet.g && p.meet.g.state === 'await') p.goal = 'meet';
        else { p.goal = 'gspot'; p.spot = this.meetSpot(); p.spotLv = this.arrExitLv; }
      }
      return;
    }
    const kind = p.route[p.stage];
    if (kind === 'wait') return this.goWait(p);
    if (kind === 'claim') return this.goClaim(p);
    const q = this.chooseQueue(p, this.stageKinds(p, kind));
    if (!q) {
      if (kind === 'kiosk' || kind === 'sbd') { // no bag drop available: use a staffed counter instead
        p.route.splice(p.stage, kind === 'kiosk' && p.route[p.stage + 1] === 'sbd' ? 2 : 1, 'manual'); p.fallback = true; p.stage--; return this.nextStage(p);
      }
      if (kind === 'passport' && p.egate && !p.egateFailed) { p.egateFailed = true; p.stage--; return this.nextStage(p); }
      if (kind === 'manual' || kind === 'bp') p.unserved = true;
      return this.nextStage(p); // nothing serves this step: skip it
    }
    p.q = q; p.state = 'walk'; p.goal = 'queue';
    p.cur = { kind: kind === 'passport' ? q.kind : kind, q: q.id, tReq: this.t, arr: !!p.arr };
  };

  // ---- airside waiting: a seat or a spot in the waiting area of the flight's gate, until the group is called
  Sim.prototype.groupCall = function (p) {
    const T = this.ft[p.f]; if (!T) return this.t;
    if (T.model === 'free') return T.start;
    const step = Math.min(T.interval, Math.max(30, (T.close - T.start - 8 * 60) / Math.max(1, T.groups))); // the last group is called well before the gate closes
    return T.start + p.group * step;
  };
  Sim.prototype.goTime = function (p) {
    const T = this.ft[p.f]; if (!T) return this.t;
    if (p.ignorer) return T.start - (0.2 + 0.8 * p.react2) * (this.P.earlyMax || 15) * 60;
    return this.groupCall(p) + p.react2 * (this.P.callReactMax || 4) * 60;
  };
  Sim.prototype.goWait = function (p) {
    const gid = this.gateOf[p.f], g = gid && this.res[gid];
    p.cur = { kind: 'wait', tReq: this.t };
    if (!g) return this.nextStage(p);
    // plan the time airside: lounge for eligible passengers, else maybe toilets, a shop, food
    const T = this.ft[p.f], area = T && T.schengen ? 'schengen' : 'nonschengen', P = this.P;
    const spare = (this.goTime(p) - this.t) / 60;
    const pick = kind => { let best = null, bd = Infinity; for (const v of this.venues) { if (v.kind !== kind || (v.o.area !== area && v.o.area !== 'any')) continue; const d = Math.hypot(v.door[0] - p.x, v.door[1] - p.z) + (v.lv === p.lv ? 0 : 40); if (d < bd) { bd = d; best = v; } } return best; };
    p.visits = [];
    const lounge = p.lounge && pick('lounge');
    if (lounge && spare > 15) p.visits.push(lounge);
    else p.visits = this.checkNeeds(p, 0.25, 2); // first look round on reaching airside
    p.needT = this.t; p.gate = g; this.nextVisit(p);
  };
  Sim.prototype.nextVisit = function (p) {
    const v = p.visits && p.visits.shift();
    if (v) { p.venue = v; p.state = 'walk'; p.goal = 'venue'; p.q = null; return; }
    this.goWaitSpot(p);
  };
  Sim.prototype.arriveVenue = function (p) {
    const v = p.venue;
    if (!this.venueOpen(v, this.t)) return this.nextVisit(p); // closed by the time they got there
    if (v.kind === 'toilet' && this.wcNone(v, this.wcNeed(p))) { v.full++; return this.nextVisit(p); } // no ladies' (or gents') side here
    if (v.kind === 'toilet' ? (this.wcWaiting(v, this.wcNeed(p)) || !this.wcFits(v, this.wcEff(v, this.wcNeed(p)))) : v.inside + p.size > v.o.capacity) {
      if (v.kind === 'toilet') { p.state = 'vqueue'; p.vqT = this.t; p.wcQ = this.wcNeed(p); v.queue.push(p); return; } // queue outside the toilets (the ladies' and the gents' each fill on their own)
      v.full++; return this.nextVisit(p);
    }
    this.enterVenue(p, v);
  };
  Sim.prototype.enterVenue = function (p, v) {
    const per = this.PERS[p.persona] || this.PERS.leisure, spent = (v.o.spend || 0) * p.size * per.spend * (0.6 + 0.8 * this.rnd());
    let wcF = 1; if (v.kind === 'toilet') { const need = this.wcNeed(p), eff = this.wcEff(v, need); this.wcIn(v, eff); p.wcN = eff; p.wcQ = null; if (need[0]) wcF = +this.P.toiletFemaleFactor || 1; wcF *= Math.max(1, eff[0] ? need[0] / eff[0] : 1, eff[1] ? need[1] / eff[1] : 1); }
    v.inside += p.size; v.peak = Math.max(v.peak, v.inside); v.visits += p.size; v.spend += spent;
    const ps = this.personaStat(p); ps.visits[v.kind] = (ps.visits[v.kind] || 0) + p.size; ps.spend += spent;
    const o = v.o, ip = tf(o, (this.rnd() - 0.5) * Math.max(0.5, o.w - 2), (this.rnd() - 0.5) * Math.max(0.5, o.d - 2));
    p.x = ip[0]; p.z = ip[1]; p.state = 'inside'; p.seated = v.kind === 'food' || v.kind === 'lounge';
    const goT = this.goTime(p);
    if (v.kind === 'lounge') p.until = Math.max(this.t + 120, goT - 6 * 60);
    else p.until = Math.min(goT - 8 * 60, this.t + 60 * (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * (v.kind === 'toilet' ? wcF : per.dwell));
    if (p.until < this.t + 60) p.until = this.t + 60;
  };
  Sim.prototype.personaStat = function (p) { const k = p.persona || 'leisure', S2 = this.pstats || (this.pstats = {}); return S2[k] || (S2[k] = { pax: 0, visits: {}, spend: 0 }); };
  Sim.prototype.leaveVenue = function (p) {
    const v = p.venue; v.inside -= p.size; p.venue = null; p.seated = false;
    if (v.kind === 'toilet' && p.wcN) { v.inF -= p.wcN[0]; v.inM -= p.wcN[1]; p.wcN = null; }
    p.x = v.door[0]; p.z = v.door[1];
    this.admitToilet(v);
    while (v.kind !== 'toilet' && v.queue.length && v.inside + v.queue[0].size <= v.o.capacity) { const q = v.queue.shift(); v.waits.push((this.t - q.vqT) / 60); this.enterVenue(q, v); }
    if (v.kind === 'lounge' || this.t >= this.goTime(p) - 90) { // straight on to the gate
      if (p.cur && p.cur.kind === 'wait') { p.cur.tArr = p.cur.tArr || this.t; p.cur.tEnd = this.t; p.rec.push(p.cur); p.cur = null; }
      p.visits = []; return this.nextStage(p);
    }
    this.nextVisit(p);
  };
  Sim.prototype.goWaitSpot = function (p) {
    const g = p.gate, T = this.ft[p.f];
    const gx = g.o.x, gz = g.o.z, glv = g.lv;
    const want = T && T.schengen ? 'schengen' : 'nonschengen';
    const nz = nearestZone(this.zones.filter(z => z.lv === glv).map(z => z.o), gx, gz, want); const zn = nz ? this.zones.find(z => z.o === nz) : null;
    p.zone = zn || null;
    const bq = this.queues.find(q => q.kind === 'board' && q.targets.indexOf(g) >= 0);
    p.nav = bq ? bq.field : this.fieldExit; p.navPt = bq ? bq.g.entry : [gx, gz]; p.spotLv = glv;
    let spot = null;
    if (zn && p.size <= 4 && this.rnd() < (this.P.seatShare || 0)) {
      // one seat each, side by side on one bench if they can; a group that doesn't mind splits up over seats close to each other
      const inZone = st => !st.by && st.lv === glv && inRect(zn.o, zn.r, st.x, st.z);
      const run = st => { const r = [st]; let c = st; while (r.length < p.size && c.next && !c.next.by) { c = c.next; r.push(c); } return r.length === p.size ? r : null; };
      const free = this.seats.filter(st => inZone(st) && run(st));
      let got = null;
      if (free.length) {
        // people leave a seat free between themselves and a stranger when they can (the buffer seat), so a seat next to someone scores worse
        const taken = this.seats.filter(st => st.by && st.lv === glv && inZone(Object.assign({}, st, { by: null })));
        const nb = r => { let k = 0; for (const t of taken) for (const e of [r[0], r[r.length - 1]]) if (Math.hypot(t.x - e.x, t.z - e.z) < 0.75) k++; return k; };
        const sc = free.map(st => { const r = run(st); return { st, v: Math.hypot(st.x - gx, st.z - gz) + 8 * nb(r) }; }).sort((a, b) => a.v - b.v);
        got = run(sc[Math.floor(this.rnd() * Math.min(sc.length, 6))].st);
      }
      else if (p.size > 1 && this.rnd() < (p.persona === 'family' ? 0.35 : 0.75)) {
        const any = this.seats.filter(inZone).sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
        if (any.length >= p.size) { const first = any[Math.floor(this.rnd() * Math.min(any.length, 6))]; const near = any.filter(st => st !== first && Math.hypot(st.x - first.x, st.z - first.z) < 6).sort((a, b) => Math.hypot(a.x - first.x, a.z - first.z) - Math.hypot(b.x - first.x, b.z - first.z)); if (near.length >= p.size - 1) got = [first].concat(near.slice(0, p.size - 1)); }
      }
      if (got) {
        got.forEach(st => { st.by = p; }); p.seat = got[0]; p.seats = got; if (got.length >= 2) p.seat2 = got[1];
        spot = [got[0].x, got[0].z]; if (got.length === 2 && got[0].next === got[1]) spot = [(got[0].x + got[1].x) / 2, (got[0].z + got[1].z) / 2];
      }
    }
    if (!spot) {
      let bestD = Infinity; const gr = this.G(glv);
      for (let k = 0; k < 14; k++) {
        let x, z;
        if (zn) { const l = [(this.rnd() - 0.5) * zn.o.w, (this.rnd() - 0.5) * zn.o.d]; const w = tf(zn.o, l[0], l[1]); x = w[0]; z = w[1]; }
        else { x = gx + (this.rnd() - 0.5) * 16; z = gz + (this.rnd() - 0.5) * 16; }
        if (gr.isBlocked(x, z) || !this.clearOfQueues(x, z, glv, 0.6)) continue;
        const d = Math.hypot(x - gx, z - gz) * (0.6 + this.rnd()) + 3 * edgeScore(gr.edgeDist(x, z)); // near a wall, pillar or bench rather than in the open
        if (d < bestD) { bestD = d; spot = [x, z]; }
      }
      if (!spot) spot = [p.navPt[0], p.navPt[1]];
    }
    p.spot = spot; p.state = 'walk'; p.goal = 'spot'; p.q = null;
  };
  Sim.prototype.freeSeatP = function (p) { const had = !!p.seat; if (p.seats) { for (const st of p.seats) if (st.by === p) st.by = null; p.seats = null; } if (p.seat) { p.seat.by = null; p.seat = null; } if (p.seat2) { p.seat2.by = null; p.seat2 = null; } p.seated = false; if (!p.trip) p.memPos = null; if (had) this.stepOut(p); };
  Sim.prototype.stepOut = function (p) { // stand up from a bench onto free floor
    const g = this.G(p.lv); if (!g.isBlocked(p.x, p.z)) return;
    const k = g.nearestFree(p.x, p.z); if (k >= 0) { p.x = (k % g.cols + 0.5) * CELL; p.z = (((k / g.cols) | 0) + 0.5) * CELL; }
  };
  Sim.prototype.arriveSpot = function (p) {
    p.state = 'dwell'; p.vx = p.vz = 0;
    if (p.seat) { p.seated = true; p.x = p.spot[0]; p.z = p.spot[1]; const a = (p.seat.o.rot || 0) * DEG; p.hx = Math.sin(a); p.hz = Math.cos(a); }
    if (p.seats && p.seats.length > 1) { p.memPos = {}; p.seats.forEach((st, m) => { const a = (st.o.rot || 0) * DEG; p.memPos[m] = { x: st.x, z: st.z, hx: Math.sin(a), hz: Math.cos(a), seated: true }; }); } // each on their own seat
    p.until = this.goTime(p);
    if (p.cur && p.cur.kind === 'wait' && p.cur.tArr == null) p.cur.tArr = this.t;
  };
  Sim.prototype.stepDwell = function (p) {
    if (p.trip) { this.stepTrip(p); if (p.trip) return; } // someone went off on their own: the others wait for them
    if (this.t < p.until) {
      if (!p.lounge && p.persona && this.t - (p.needT || 0) >= 300) { // every five minutes of waiting: anything they now want to do?
        const h = (this.t - (p.needT || this.t)) / 3600; p.needT = this.t;
        const v = this.checkNeeds(p, h, 1);
        if (v.length) {
          // in a group, often just one of them goes (to the toilets, to fetch coffee, to look round the shop) and comes back
          let solo = { toilet: 0.8, food: 0.45, shop: 0.4 }[v[0].kind] || 0;
          if (v[0].kind === 'toilet' && p.persona === 'family' && p.wcWho >= 2) solo = 0; // a child: the whole family goes
          if (p.size > 1 && this.rnd() < solo) this.startTrip(p, v[0]);
          else { this.freeSeatP(p); p.visits = v; this.nextVisit(p); }
        }
      }
      return;
    }
    this.freeSeatP(p);
    if (p.cur && p.cur.kind === 'wait') { p.cur.tEnd = this.t; p.rec.push(p.cur); p.cur = null; }
    if (p.hold) { p.hold = false; p.stage--; } // rejected at the gate: go back into the boarding queue
    this.nextStage(p);
  };
  // ---- one member of a waiting group goes somewhere alone and comes back
  Sim.prototype.startTrip = function (p, v) {
    const m = v.kind === 'toilet' && p.wcWho != null ? p.wcWho : p.size > 2 && v.kind === 'food' ? 0 : Math.floor(this.rnd() * Math.min(p.size, p.persona === 'family' ? 2 : p.size)); // children don't go alone
    const home = p.memPos && p.memPos[m] ? Object.assign({}, p.memPos[m]) : null;
    let x = p.x, z = p.z; if (home) { x = home.x; z = home.z; } else { const it = p.formF.items.find(i => i.t === 0 && i.m === m); if (it) { x = p.x - p.hx * (it.ds - 0.5) - p.hz * it.lat; z = p.z - p.hz * (it.ds - 0.5) + p.hx * it.lat; } }
    p.memPos = p.memPos || {};
    p.trip = { m, v, state: 'go', home: home || { x, z, hx: p.hx, hz: p.hz }, pos: { x, z, hx: p.hx, hz: p.hz, walking: true } };
    p.memPos[m] = p.trip.pos; // the others keep their seat for them (a bag or coat on it)
  };
  // a toilet trip that gives up while in line (or just let in): out of the line, places given back
  Sim.prototype.tripLeaveLine = function (tr) {
    const v = tr.v; if (v.kind !== 'toilet') return;
    if (tr.inQ) { const i = v.queue.indexOf(tr.inQ); if (i >= 0) v.queue.splice(i, 1); tr.inQ = null; }
    if (tr.admitted && tr.wcN) { v.inF -= tr.wcN[0]; v.inM -= tr.wcN[1]; tr.wcN = null; tr.admitted = false; }
    this.admitToilet(v);
  };
  Sim.prototype.stepTrip = function (p) {
    const tr = p.trip, v = tr.v, pos = tr.pos, dt = this.P.dt, sp = ((p.mem && p.mem[tr.m] && p.mem[tr.m].spd) || p.speed) * 0.95, g = this.G(p.lv);
    const step = (tx, tz) => { const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz); if (d < 0.05) return true; pos.hx = dx / d; pos.hz = dz / d; const st = Math.min(d, sp * dt); pos.x += dx / d * st; pos.z += dz / d * st; return d < 0.6; };
    const hurry = this.t >= p.until - 60; // boarding call: back now
    if (tr.state === 'go') {
      const f = this.fld(v.field, p), k = g.idx(pos.x, pos.z), d = Math.hypot(v.door[0] - pos.x, v.door[1] - pos.z);
      if (hurry) { tr.state = 'back'; return; }
      if (d < 0.9) { tr.state = 'door'; return; }
      if (f && k >= 0 && f.dist[k] < Infinity && d > 2.5 && (f.dir[2 * k] || f.dir[2 * k + 1])) { pos.hx = f.dir[2 * k]; pos.hz = f.dir[2 * k + 1]; pos.x += pos.hx * sp * dt; pos.z += pos.hz * sp * dt; if (g.isBlocked(pos.x, pos.z)) { pos.x -= pos.hx * sp * dt; pos.z -= pos.hz * sp * dt; } }
      else step(v.door[0], v.door[1]);
    } else if (tr.state === 'door') {
      if (hurry) { this.tripLeaveLine(tr); tr.state = 'back'; return; }
      if (v.kind === 'toilet') {
        const need = this.wcNeed(p, tr.m);
        if (!tr.admitted) {
          if (this.wcNone(v, need)) { tr.state = 'back'; return; } // no side for them here
          if (tr.inQ) return; // waiting in line
          if (this.wcWaiting(v, need) || !this.wcFits(v, need)) { tr.inQ = { trip: tr, p, size: 1, wcQ: need, vqT: this.t }; v.queue.push(tr.inQ); return; }
          this.wcIn(v, need); tr.wcN = need;
        }
        tr.admitted = false;
      }
      else if (v.inside + 1 > v.o.capacity) return; // waits outside until there is room
      v.inside += 1; v.peak = Math.max(v.peak, v.inside); v.visits += 1; const per = this.PERS[p.persona] || this.PERS.leisure, spent = (v.o.spend || 0) * per.spend * (0.6 + 0.8 * this.rnd()); v.spend += spent;
      const ps = this.personaStat(p); ps.visits[v.kind] = (ps.visits[v.kind] || 0) + 1; ps.spend += spent; p.need = p.need || {}; p.need[v.kind] = (p.need[v.kind] || 0);
      const o = v.o, ip = tf(o, (this.rnd() - 0.5) * Math.max(0.5, o.w - 2), (this.rnd() - 0.5) * Math.max(0.5, o.d - 2)); pos.x = ip[0]; pos.z = ip[1]; pos.walking = false;
      tr.state = 'in'; tr.until = this.t + 60 * (v.kind === 'toilet' ? (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * (tr.wcN && tr.wcN[0] ? +this.P.toiletFemaleFactor || 1 : 1) : v.kind === 'food' ? 3 + 4 * this.rnd() : (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * per.dwell * 0.8);
    } else if (tr.state === 'in') {
      if (this.t < tr.until && !hurry) return;
      v.inside -= 1; if (tr.wcN) { v.inF -= tr.wcN[0]; v.inM -= tr.wcN[1]; tr.wcN = null; this.admitToilet(v); } pos.x = v.door[0]; pos.z = v.door[1]; pos.walking = true; tr.state = 'back';
    } else if (tr.state === 'back') {
      if (!tr.path) { tr.path = g.astar(pos.x, pos.z, tr.home.x, tr.home.z, 30000) || [[tr.home.x, tr.home.z]]; tr.pi = 0; }
      while (tr.pi < tr.path.length - 1 && Math.hypot(tr.path[tr.pi][0] - pos.x, tr.path[tr.pi][1] - pos.z) < 0.5) tr.pi++;
      const tgt = tr.path[Math.min(tr.pi, tr.path.length - 1)];
      if (step(tgt[0], tgt[1]) && tr.pi >= tr.path.length - 1) { // back with the others
        if (p.memPos) { if (tr.home && tr.home.seated) p.memPos[tr.m] = tr.home; else delete p.memPos[tr.m]; }
        p.trip = null; if (p.memPos && !Object.keys(p.memPos).length) p.memPos = null;
      }
    }
  };
  // after a unit: follow its exit path, from the point of the path nearest to where they are, to its end
  Sim.prototype.startExitPath = function (p, unitId) {
    const list = unitId && this.exitPaths[unitId]; if (!list) return;
    const next = p.route[p.stage + 1] || 'exit';
    const w = list.find(x => x.lv === p.lv && (!x.next || x.next === next || (x.next === 'checks' && next !== 'exit'))); if (!w) return;
    let bi = 1, bd = Infinity;
    for (let k = 1; k < w.pts.length; k++) { const a = w.pts[k - 1], b = w.pts[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(a[0] + t * dx - p.x, a[1] + t * dz - p.z); if (d < bd) { bd = d; bi = k; } }
    // a preferred path, not a rail: some take their own shortcut, some follow it part of the way and then cut across.
    // Decided from a hash of who they are and which path, so it draws no random numbers and changes nothing else.
    const P = this.P, st = this.pathStat[w.id], u = k => mix32(hashStr('xp' + k + p.id + '.' + w.id)) / 4294967296;
    const follow = w.follow != null && w.follow !== '' ? +w.follow : (P.exitPathFollow != null ? +P.exitPathFollow : 1);
    const leave = w.leave != null && w.leave !== '' ? +w.leave : (P.exitPathLeave != null ? +P.exitPathLeave : 0);
    if (st) st.offered += p.size;
    if (u('f') >= follow) { if (st) st.shortcut += p.size; return; }
    let end = w.pts.length;
    if (u('l') < leave && w.pts.length - bi >= 2) { end = bi + 1 + Math.floor(u('e') * (w.pts.length - 1 - bi)); if (st) st.leftEarly += p.size; } // cut across after a random waypoint
    else if (st) st.followed += p.size;
    p.xpath = { pts: w.pts, i: bi, end, lv: w.lv, until: this.t + 600 };
    if (this.pathUse) this.pathUse[unitId] = (this.pathUse[unitId] || 0) + 1; else this.pathUse = { [unitId]: 1 };
  };
  // let in whoever waits outside the toilets and now fits on their side, in order of arrival per side
  Sim.prototype.admitToilet = function (v) {
    if (v.kind !== 'toilet' || !v.queue.length) return;
    // in order of arrival on each side: a side that is full for the first one waiting for it stays closed to those behind;
    // a mixed party holds back only the side that is full for it (its women and men go in on their own sides)
    let bF = false, bM = false; const cap = this.wcCap(v);
    for (let i = 0; i < v.queue.length;) {
      const q = v.queue[i], need = q.wcQ || this.wcNeed(q), eff = this.wcEff(v, need);
      const okF = !eff[0] || (!bF && v.inF + eff[0] <= cap[0]), okM = !eff[1] || (!bM && v.inM + eff[1] <= cap[1]);
      if (okF && okM) {
        v.queue.splice(i, 1); const w = (this.t - q.vqT) / 60; v.waits.push(w); (need[0] ? v.waitsF : v.waitsM).push(w);
        if (q.trip) { this.wcIn(v, need); q.trip.wcN = need; q.trip.inQ = null; q.trip.admitted = true; } else this.enterVenue(q, v);
      } else { if (eff[0] && !okF) bF = true; if (eff[1] && !okM) bM = true; i++; }
    }
  };
  // each person is a woman or a man (from a hash of who they are, so it changes no other random draw)
  Sim.prototype.assignSex = function (p) { if (!p.mem) return; const fs = this.P.femaleShare != null ? +this.P.femaleShare : 0.5; for (let m = 0; m < p.mem.length; m++) if (p.mem[m] && !p.mem[m].sex) p.mem[m].sex = (mix32(hashStr('sex' + p.id + '.' + m)) / 4294967296) < fs ? 'f' : 'm'; };
  // toilets have a ladies' and a gents' side; who of the party goes in, by side
  Sim.prototype.wcNeed = function (p, onlyM) { this.assignSex(p); let f = 0, m = 0; const n = p.size; for (let i = 0; i < n; i++) { if (onlyM != null && i !== onlyM) continue; ((p.mem && p.mem[i] && p.mem[i].sex) === 'f') ? f++ : m++; } return [f, m]; };
  // a group larger than one side's places takes turns inside: it holds at most that side's places, and stays longer
  Sim.prototype.wcCap = function (v) { const o = v.o; return [o.capF != null ? o.capF : Math.ceil(o.capacity / 2), o.capM != null ? o.capM : Math.floor(o.capacity / 2)]; };
  Sim.prototype.wcEff = function (v, need) { const c = this.wcCap(v); return [Math.min(need[0], c[0]), Math.min(need[1], c[1])]; };
  Sim.prototype.wcNone = function (v, need) { const c = this.wcCap(v); return (need[0] > 0 && c[0] <= 0) || (need[1] > 0 && c[1] <= 0); }; // no places at all on a side they need
  // someone already waits at the door for that side: newcomers line up behind them
  Sim.prototype.wcWaiting = function (v, need) { for (const q of v.queue) { const n = q.wcQ || this.wcNeed(q); if ((need[0] && n[0]) || (need[1] && n[1])) return true; } return false; };
  Sim.prototype.wcFits = function (v, need) { const o = v.o; return v.inF + need[0] <= (o.capF != null ? o.capF : Math.ceil(o.capacity / 2)) && v.inM + need[1] <= (o.capM != null ? o.capM : Math.floor(o.capacity / 2)); };
  Sim.prototype.wcIn = function (v, need) { v.inF += need[0]; v.inM += need[1]; v.peakF = Math.max(v.peakF, v.inF); v.peakM = Math.max(v.peakM, v.inM); };
  Sim.prototype.removeFromQueue = function (p) {
    const q = p.q; if (!q) return;
    let i = q.list.indexOf(p); if (i >= 0) q.list.splice(i, 1);
    i = q.overflow.indexOf(p); if (i >= 0) { q.overflow.splice(i, 1); q.overflow.forEach((o, k) => { o.oslot = k; }); }
  };
  Sim.prototype.missFlight = function (p) {
    if (p.trip) { if (p.trip.state === 'door') this.tripLeaveLine(p.trip); if (p.trip.state === 'in') { p.trip.v.inside -= 1; if (p.trip.wcN) { p.trip.v.inF -= p.trip.wcN[0]; p.trip.v.inM -= p.trip.wcN[1]; this.admitToilet(p.trip.v); } } p.trip = null; }
    if (p.jobs) { for (const j of p.jobs) if (j.s.party === j) j.s.party = null; p.jobs = null; p.memPos = null; if (p.splitQ && p.splitQ.split) p.splitQ.split = p.splitQ.split.filter(x => x !== p); }
    this.removeFromQueue(p); this.freeSeatP(p);
    if (p.state === 'inside' && p.venue) { const v = p.venue; v.inside -= p.size; if (p.wcN) { v.inF -= p.wcN[0]; v.inM -= p.wcN[1]; p.wcN = null; this.admitToilet(v); } p.venue = null; }
    if (p.state === 'vqueue' && p.venue) { const i = p.venue.queue.indexOf(p); if (i >= 0) p.venue.queue.splice(i, 1); }
    if (p.state === 'conn' && p.conn) { const w = p.conn.c.wait[p.conn.dir]; const i = w.indexOf(p); if (i >= 0) w.splice(i, 1); }
    if (p.state === 'ride') return; // let them finish the ride; they are caught at the next check
    if (p.server) { p.server.party = null; p.server = null; }
    p.missedAt = p.state + ':' + (p.goal || '') + ':' + (p.cur ? p.cur.kind : (p.route[p.stage] || '')); p.missInfo = { since: p.cur && p.cur.tReq != null ? Math.round(this.t - p.cur.tReq) : null, d: p.q ? Math.round(Math.hypot(p.q.g.entry[0] - p.x, p.q.g.entry[1] - p.z)) : null, lv: p.lv, x: Math.round(p.x), z: Math.round(p.z), grp: p.group, ign: p.ignorer, lounge: p.lounge, lift: p.liftOnly }; p.missed = true; p.state = 'gone'; p.tExit = this.t; this.removed = true; this.done.push(p);
    const fs = this.flightStats[p.f]; if (fs) fs.missed += p.size;
  };

  Sim.prototype.joinQueue = function (p) {
    const q = p.q; const P = this.P;
    if (!p.formQ || p.formQPer !== q.g.perRow) { p.formQ = formation(p, q.g.perRow); p.formQPer = q.g.perRow; }
    p.len = p.formQ.len;
    if (q.overflow.length === 0 && this.tailSpace(q) >= 0.3) { this.enterPath(q, p); }
    else { p.state = 'overflow'; p.oslot = q.overflow.length; q.overflow.push(p); }
    p.cur.tJoin = this.t;
  };
  Sim.prototype.tailSpace = function (q) { const last = q.list[q.list.length - 1]; return last ? last.s - last.len - this.P.gap : q.g.len; };
  Sim.prototype.enterPath = function (q, p) {
    p.state = 'queue'; p.s = Math.min(p.len, this.tailSpace(q)); p.v = 0; p.moving = true; p.rt = -1; q.list.push(p);
  };

  Sim.prototype.step = function (dt) {
    const t = this.t, P = this.P;
    while (this.ai < this.arrivals.length && this.arrivals[this.ai].t <= t) { this.spawn(this.arrivals[this.ai]); this.ai++; }
    // opening state refreshed every 5 s (also used for open-time accounting)
    if (!(t < this.nextOpenAt)) { const span = this.nextOpenAt ? 5 : 0; this.nextOpenAt = t + 5; if (!(t < this.nextStaffAt)) { this.nextStaffAt = t + 30; this.tickStaff(t); this.tickReroute(t); } this.tickUnits(t, span); }
    const missCheck = !(t < this.nextMissAt); if (missCheck) this.nextMissAt = t + 5;
    this.buildHash();
    // queues: snake dynamics
    for (const q of this.queues) this.stepQueue(q, dt);
    // dispatch heads to free servers
    for (const q of this.queues) this.dispatch(q);
    // parties
    const act = this.active;
    for (let i = 0; i < act.length; i++) {
      const p = act[i];
      switch (p.state) {
        case 'walk': this.stepWalk(p, dt); break;
        case 'linger': this.stepLinger(p, dt); break;
        case 'overflow': this.stepOverflow(p, dt); break;
        case 'toServer': this.stepToServer(p, dt); break;
        case 'service': if (t >= p.svcEnd) this.endService(p); break;
        case 'through': this.stepThrough(p, dt); break;
        case 'recompose': if (t >= p.until) this.nextStage(p); break;
        case 'dwell': this.stepDwell(p); break;
        case 'bye': if (t >= p.until) { p.state = 'walk'; } break;
        case 'inside': if (t >= p.until) this.leaveVenue(p); break;
        case 'vqueue': if (t >= this.goTime(p) - 8 * 60) { const v = p.venue, i = v.queue.indexOf(p); if (i >= 0) v.queue.splice(i, 1); p.wcQ = null; v.full++; this.admitToilet(v); p.x = v.door[0]; p.z = v.door[1]; this.nextVisit(p); } break;
        case 'conn': this.stepConnWait(p); break;
        case 'ride': this.stepRide(p); break;
        case 'claim': if (t >= p.until) this.pickUpBags(p); break;
        case 'split': this.stepSplit(p, dt); break;
        case 'await': this.stepAwait(p); break;
        case 'greet': if (t >= p.until) { p.state = 'walk'; p.goal = 'exit'; } break;
      }
      // flight closed while still on the way: missed (those already being scanned or walking through the gate still go)
      if (missCheck && !p.escort && !p.arr && p.state !== 'gone' && !p.board && p.state !== 'service' && p.state !== 'toServer' && p.state !== 'split' && !((p.state === 'queue' || p.state === 'overflow') && p.cur && p.cur.kind === 'board')) { const T = this.ft[p.f]; if (T && this.gateOf[p.f] && t > T.close + 120) this.missFlight(p); }
    }
    if (this.removed) { this.active = this.active.filter(p => p.state !== 'gone'); this.removed = false; }
    if (this.bodiesOn) this.stepBodies(dt);
    for (const s of this.servers) if (s.party) s.res.busy += dt;
    // samples
    if (t - this.lastSample >= 60) this.sample();
    const cInt = 5; // the same in every run, so a live day and a whole-day run give the same figures
    if (t - this.lastComfort >= cInt) { this.comfortSample(cInt); this.lastComfort = t; }
    this.t += dt;
  };

  Sim.prototype.stepQueue = function (q, dt) {
    const P = this.P, L = q.g.len, vmax = P.queueSpeed;
    let pax = 0;
    for (let i = 0; i < q.list.length; i++) {
      const p = q.list[i];
      const limit = i === 0 ? L : q.list[i - 1].s - q.list[i - 1].len - P.gap;
      const space = limit - p.s;
      if (p.moving) {
        if (space <= 0.02) { p.moving = false; p.v = 0; p.s = Math.min(p.s, limit); }
        else { p.v = Math.min(vmax, p.v + 1.2 * dt); p.s += Math.min(p.v * dt, space); }
      } else {
        if (space > P.startGap) {
          if (p.rt < 0) p.rt = this.t + P.reactMin + (P.reactMax - P.reactMin) * (p.react * 0.6 + 0.4 * this.rnd());
          if (this.t >= p.rt) { p.moving = true; p.rt = -1; }
        } else p.rt = -1;
      }
      pax += p.size;
    }
    // overflow → path
    while (q.overflow.length && this.tailSpace(q) >= 0.3) {
      const p = q.overflow.shift(); this.enterPath(q, p);
      q.overflow.forEach((o, k) => { o.oslot = k; });
    }
    // spill-over counts only when the lanes are actually full (not a party briefly waiting at an empty entry)
    let occ = 0; for (const p of q.list) occ += p.len + P.gap;
    let opax = 0; if (occ >= 0.8 * L) for (const p of q.overflow) opax += p.size;
    q.paxNow = pax; q.overNow = opax; q.occNow = occ / L;
    if (pax > q.maxPax) q.maxPax = pax; if (opax > q.maxOver) q.maxOver = opax;
    q.overPaxSec += opax * dt; if (opax > 0) q.fullSec += dt;
  };

  // a free unit for the next party (or person), by the queue's rule
  Sim.prototype.pickServer = function (q, p) {
    let best = null, bd = Infinity; const pol = q.dispatch, free = [];
    for (let ti = 0; ti < q.targets.length; ti++) {
      const r = q.targets[ti];
      if (!r.openNow) continue;
      if (!this.targetFits(r, q.kind, p) || r.mode === 'closed') continue;
      for (const s of r.servers) {
        if (s.party || s.off) continue; const d = Math.hypot(s.x - q.g.exit[0], s.z - q.g.exit[1]);
        const score = pol === 'nearest' ? d : pol === 'order' ? ti * 100 + s.i : pol === 'random' ? 0 : (s.freeAt == null ? -1e9 : s.freeAt) + d * 0.01;
        if (pol === 'random') free.push(s); else if (score < bd) { bd = score; best = s; }
      }
    }
    if (pol === 'random' && free.length) best = free[Math.floor(this.rnd() * free.length)];
    return best;
  };
  Sim.prototype.dispatch = function (q) {
    let guard = 0;
    // members of parties going through one by one get the next free units first
    if (q.split && q.split.length) { for (const p of q.split) this.dispatchMembers(q, p); q.split = q.split.filter(p => p.pending && p.pending.length); if (q.split.length) return; }
    while (q.list.length && guard++ < 8) {
      const p = q.list[0];
      if (p.s < q.g.len - 0.6) return; // not at the head position yet
      let best = null, bd = Infinity;
      const T = q.kind === 'board' ? this.ft[p.f] : null;
      if (T && this.t < T.start) return; // boarding not started: early birds wait at the head of the line
      // APV, security, passport, e-gates, one-way gates, boarding: everyone goes through on their own, then the group gathers again
      if (INDIV[q.kind] && p.size > 1 && !(T && T.strict && T.model !== 'free' && this.t < this.groupCall(p) - 30)) {
        if (!this.pickServer(q, p)) return;
        q.list.shift(); p.state = 'split'; p.pending = []; for (let m = 0; m < p.size; m++) p.pending.push(m); p.jobs = []; p.memPos = {}; p.splitQ = q; p.regroup = null;
        const ex = q.g.exit, h = pathAt(q.g, q.g.len); p.x = ex[0]; p.z = ex[1]; p.hx = h[2]; p.hz = h[3];
        p.cur.tDisp = this.t; (q.split || (q.split = [])).push(p);
        this.dispatchMembers(q, p);
        if (p.pending.length) return; else { q.split = q.split.filter(x => x !== p); continue; }
      }
      const pol = q.dispatch, free = [];
      for (let ti = 0; ti < q.targets.length; ti++) {
        const r = q.targets[ti];
        if (!r.openNow) continue;
        if (!this.targetFits(r, q.kind, p) || r.mode === 'closed') continue;
        for (const s of r.servers) {
          if (s.party || s.off) continue; const d = Math.hypot(s.x - q.g.exit[0], s.z - q.g.exit[1]);
          // longest free first: the unit that has stood idle longest calls the next party (ties: the nearer one)
          const score = pol === 'nearest' ? d : pol === 'order' ? ti * 100 + s.i : pol === 'random' ? 0 : (s.freeAt == null ? -1e9 : s.freeAt) + d * 0.01;
          if (pol === 'random') free.push(s); else if (score < bd) { bd = score; best = s; }
        }
      }
      if (pol === 'random' && free.length) best = free[Math.floor(this.rnd() * free.length)];
      let pi = 0;
      if (!best && q.alloc) { // desks given to flights: staff call the next passengers for a free desk's flight out of the line
        for (let i = 1; i < Math.min(q.list.length, 12) && !best; i++) { const s2 = this.pickServer(q, q.list[i]); if (s2) { best = s2; pi = i; } }
      }
      if (!best) return;
      const pp = q.list[pi]; q.list.splice(pi, 1);
      if (pp !== p) { const a = pathAt(q.g, pp.s); pp.x = a[0]; pp.z = a[1]; pp.hx = a[2]; pp.hz = a[3]; best.party = pp; pp.server = best; pp.state = 'toServer'; pp.cur.tDisp = this.t; pp.cur.res = best.res.id; continue; }
      best.party = p; p.server = best; p.state = 'toServer';
      const ex = q.g.exit; p.x = ex[0]; p.z = ex[1];
      const h = pathAt(q.g, q.g.len); p.hx = h[2]; p.hz = h[3];
      p.cur.tDisp = this.t; p.cur.res = best.res.id;
    }
  };

  // ---- one person at a time through a unit (individual checks); the group waits for each other beyond it
  Sim.prototype.dispatchMembers = function (q, p) {
    const h = pathAt(q.g, q.g.len);
    while (p.pending.length) {
      const s = this.pickServer(q, p); if (!s) break;
      const m = p.pending.shift(), k = p.jobs.length;
      const job = { p, m, s, state: 'toServer', x: q.g.exit[0] - h[2] * 0.5 * k, z: q.g.exit[1] - h[3] * 0.5 * k, hx: h[2], hz: h[3] };
      s.party = job; p.jobs.push(job); p.memPos[m] = job;
      if (!p.cur.res) p.cur.res = s.res.id;
    }
    // those still waiting stand at the head of the line, one behind the other
    p.pending.forEach((m, i) => { p.memPos[m] = { x: q.g.exit[0] - h[2] * (0.55 * i), z: q.g.exit[1] - h[3] * (0.55 * i), hx: h[2], hz: h[3] }; });
  };
  Sim.prototype.stepSplit = function (p, dt) {
    const v = Math.min(this.P.walkSpeed, p.speed) * 0.9, rnd = this.rnd;
    const moveTo = (j, tx, tz, sp) => { const dx = tx - j.x, dz = tz - j.z, d = Math.hypot(dx, dz); if (d > 0.02) { j.hx = dx / d; j.hz = dz / d; } if (d <= sp * dt + 0.05) { j.x = tx; j.z = tz; return true; } j.x += dx / d * sp * dt; j.z += dz / d * sp * dt; return false; };
    let done = 0;
    for (const j of p.jobs) {
      const s = j.s, r = s.res, o = r.o;
      if (j.state === 'toServer') {
        if (moveTo(j, s.x, s.z, v)) {
          j.state = 'service'; const a = (o.rot || 0) * DEG; j.hx = Math.sin(a); j.hz = -Math.cos(a);
          let base = (o.kind === 'passport' && !p.eu && o.tPax2 ? o.tPax2 : o.tPax) || 0;
          let dur = lognorm(rnd, Math.max(2, base), o.cv || 0);
          if ((o.failRate || 0) > 0 && rnd() < o.failRate) { dur += o.kind === 'egate' ? (o.tFail || 25) : (o.tFail || 0); p.failed = p.failed || o.kind === 'security'; }
          if (j.help || s.down) { dur += this.P.helpPax; j.help = false; }
          j.until = this.t + dur; if (p.cur.tStart == null) p.cur.tStart = this.t;
        }
      } else if (j.state === 'service') {
        if (this.t >= j.until) { s.party = null; s.freeAt = this.t; r.pax += 1; if (j === p.jobs[0]) r.served++; j.state = 'through'; }
      } else if (j.state === 'through') {
        if (moveTo(j, s.tx, s.tz, v * 0.9)) {
          if (o.kind === 'gate') { j.state = 'gone'; p.memPos[j.m] = { x: s.tx, z: s.tz, hx: j.hx, hz: j.hz, hidden: true }; continue; } // on board
          if (!p.regroup) { const ax = s.tx - s.x, az = s.tz - s.z, l = Math.hypot(ax, az) || 1; p.regroup = this.edgeNear(r.lv, s.tx + ax / l * 2.2, s.tz + az / l * 2.2, 3); }
          j.state = (o.tAfter || 0) > 0 ? 'repack' : 'regroup'; j.until = this.t + (o.tAfter || 0) * (0.5 + rnd()) * (p.bags || p.mem[j.m].bp ? 1 : 0.6) / Math.max(1, p.size * 0.6);
        }
      } else if (j.state === 'repack') { if (this.t >= j.until) j.state = 'regroup'; }
      else if (j.state === 'regroup') { const k = p.jobs.indexOf(j), a = k * 2.1; if (moveTo(j, p.regroup[0] + Math.cos(a) * 0.55, p.regroup[1] + Math.sin(a) * 0.55, v * 0.8)) j.state = 'waiting'; }
      if (j.state === 'waiting' || j.state === 'gone') done++;
    }
    if (p.pending.length || done < p.size) return;
    // everyone is through: the party moves on together
    const cur = p.cur; cur.tEnd = this.t; cur.dur = this.t - (cur.tStart || this.t); p.rec.push(cur); p.cur = null; p.jobs = null; p.memPos = null; p.splitQ = null;
    if (cur.kind === 'board') {
      p.state = 'gone'; p.boarded = true; p.tExit = this.t; this.removed = true; this.done.push(p);
      const fs = this.flightStats[p.f]; if (fs) { fs.boarded += p.size; if (fs.first == null) fs.first = this.t; fs.last = this.t; }
      return;
    }
    p.x = p.regroup[0]; p.z = p.regroup[1]; p.state = 'walk'; this.startExitPath(p, cur.res); this.nextStage(p);
  };
  // a free standing point near (x, z), preferring to be close to a wall, column or barrier rather than in the open
  Sim.prototype.edgeNear = function (lv, x, z, r) {
    const g = this.G(lv); let best = null, bs = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = k * 2.399, rr = r * Math.sqrt((k + 0.5) / 16), px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
      if (g.isBlocked(px, pz)) continue;
      const sc = Math.hypot(px - x, pz - z) * 0.5 + edgeScore(g.edgeDist(px, pz));
      if (sc < bs) { bs = sc; best = [px, pz]; }
    }
    return best || (g.isBlocked(x, z) ? (() => { const k = g.nearestFree(x, z); return k >= 0 ? [(k % g.cols + 0.5) * CELL, (((k / g.cols) | 0) + 0.5) * CELL] : [x, z]; })() : [x, z]);
  };

  Sim.prototype.stepToServer = function (p, dt) {
    const s = p.server, dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz), v = Math.min(this.P.walkSpeed, p.speed) * 0.9;
    if (d < 0.08 + v * dt) {
      p.x = s.x; p.z = s.z; p.state = 'service';
      const r = s.res, o = r.o; const a = (o.rot || 0) * DEG; p.hx = Math.sin(a); p.hz = -Math.cos(a);
      let base;
      if (r.kind === 'station') base = ((o.kind === 'passport' && !p.eu && o.tPax2 ? o.tPax2 : o.tPax) || 0) * p.size;
      else if (p.cur.kind === 'bp') base = (o.tBP || 30) * p.size;
      else base = (o.tPax || 0) * p.size + (o.tBag || 0) * p.bags;
      let dur = lognorm(this.rnd, Math.max(3, base), o.cv || 0);
      if (p.cur.kind === 'sbd' && p.etag) dur *= 0.92;
      p.cur.fail = (o.failRate || 0) > 0 && this.rnd() < o.failRate;
      if (p.cur.fail && r.kind === 'station' && o.kind !== 'egate') { dur += o.tFail || 0; p.cur.fail = false; p.cur.extra = true; }
      // boarding: a strict airline turns away passengers whose group has not been called yet
      if (r.kind === 'station' && o.kind === 'gate') { const T = this.ft[p.f]; if (T && T.strict && T.model !== 'free' && this.t < this.groupCall(p) - 30) { p.cur.reject = true; dur = Math.min(dur, 6 + 6 * this.rnd()); } }
      if (p.help || s.down) { dur += this.P.helpPax; p.cur.help = true; p.help = false; }
      p.svcEnd = this.t + dur; p.cur.tStart = this.t; p.cur.dur = dur;
      return;
    }
    p.x += dx / d * v * dt; p.z += dz / d * v * dt; p.hx = dx / d; p.hz = dz / d;
  };

  Sim.prototype.endService = function (p) {
    const s = p.server, r = s.res; s.party = null; s.freeAt = this.t; p.server = null;
    p.cur.tEnd = this.t; p.rec.push(p.cur);
    const cur = p.cur; p.cur = null;
    if (cur.reject) { // back to the waiting area near the gate until the group is called
      const fs = this.flightStats[p.f]; if (fs) fs.rejected += p.size;
      p.x -= p.hx * 0.6; p.z -= p.hz * 0.6; p.hx = -p.hx; p.hz = -p.hz;
      const e = this.queues.find(q => q.id === cur.q); const base = e ? e.g.entry : [p.x, p.z], o = e ? e.g.entryOut : [0, 1];
      const ol = Math.hypot(o[0], o[1]) || 1; let spot = [base[0] + o[0] / ol * (3 + 3 * this.rnd()) + (this.rnd() - 0.5) * 4, base[1] + o[1] / ol * (3 + 3 * this.rnd()) + (this.rnd() - 0.5) * 4];
      if (this.G(p.lv).isBlocked(spot[0], spot[1])) spot = [base[0] + o[0] / ol * 2, base[1] + o[1] / ol * 2];
      p.hold = true; p.ignorer = false; p.spot = spot; p.spotLv = p.lv; p.nav = e ? e.field : this.fieldExit; p.navPt = base; p.state = 'walk'; p.goal = 'spot';
      return;
    }
    r.served++; r.pax += p.size;
    if ((cur.kind === 'manual' || cur.kind === 'sbd') && !cur.fail && p.bags) { // hold bags are gone now; cabin bags stay
      for (const m of p.mem) { if (m.bags) m.cabin = this.rnd() < 0.55; m.bags = 0; }
      p.bags = 0; p.trolley = false; p.liftOnly = !!(p.prm || p.liftPref); p.formF = formation(p, 2); p.formQ = null;
    }
    if (cur.fail) {
      p.failed = true;
      if (cur.kind === 'egate') { p.egateFailed = true; p.route.splice(p.stage + 1, 0, 'passport'); }
      else p.route.splice(p.stage + 1, 0, 'manual'); // bag drop or bag tag failure: to a staffed counter
    }
    if (r.kind === 'station' && cur.kind === 'egate' && cur.fail) { p.x -= p.hx * 0.8; p.z -= p.hz * 0.8; p.hx = -p.hx; p.hz = -p.hz; return this.nextStage(p); } // rejected: back to a booth on the same side
    if (r.kind === 'station') { p.state = 'through'; p.thr = [s.tx, s.tz]; p.tAfter = r.o.tAfter || 0; p.board = r.o.kind === 'gate'; return; }
    // leave the counter a step back into the hall, then along its exit path if it has one
    p.x -= p.hx * 0.6; p.z -= p.hz * 0.6; p.hx = -p.hx; p.hz = -p.hz;
    this.startExitPath(p, r.id);
    this.nextStage(p);
  };
  Sim.prototype.stepThrough = function (p, dt) {
    const dx = p.thr[0] - p.x, dz = p.thr[1] - p.z, d = Math.hypot(dx, dz), v = Math.min(this.P.walkSpeed, p.speed) * 0.8;
    if (d > 0.05) { p.hx = dx / d; p.hz = dz / d; }
    if (d < v * dt + 0.05) {
      p.x = p.thr[0]; p.z = p.thr[1];
      if (p.board) { // through the gate door onto the aircraft
        p.state = 'gone'; p.boarded = true; p.tExit = this.t; this.removed = true; this.done.push(p);
        const fs = this.flightStats[p.f]; if (fs) { fs.boarded += p.size; if (fs.first == null) fs.first = this.t; fs.last = this.t; }
        return;
      }
      if (p.cur == null && p.rec.length) this.startExitPath(p, p.rec[p.rec.length - 1].res);
      if (p.tAfter > 0) { p.state = 'recompose'; p.until = this.t + p.tAfter * (0.5 + this.rnd()) * (p.bags || p.mem.some(m => m.bp) ? 1 : 0.6); return; }
      this.nextStage(p); return;
    }
    p.x += dx / d * v * dt; p.z += dz / d * v * dt;
  };

  Sim.prototype.buildHash = function () {
    const h = this.hhead; h.fill(-1); const act = this.active, hc = this.hcols, cs = this.hashCell;
    if (!this.hnext || this.hnext.length < act.length) this.hnext = new Int32Array(Math.max(1024, act.length * 2));
    const nx = this.hnext;
    for (let i = 0; i < act.length; i++) {
      const p = act[i]; nx[i] = -1; p.hi = i;
      if (p.state === 'queue' || p.state === 'gone' || p.seated || p.state === 'inside' || p.state === 'ride') continue;
      const ci = Math.max(0, Math.min(hc - 1, (p.x / cs) | 0)), cj = Math.max(0, Math.min(this.hrows - 1, (p.z / cs) | 0)), k = (p.li || 0) * hc * this.hrows + cj * hc + ci;
      nx[i] = h[k]; h[k] = i;
    }
  };

  Sim.prototype.stepWalk = function (p, dt) {
    const g = this.G(p.lv); let tx, tz, F, tLv, near = 2.5, radius = 0.7, onArrive;
    const goal = p.goal;
    if (p.escort) {
      if (goal === 'follow') {
        const h = p.host; if (h.state === 'gone' || (h.state !== 'walk' && h.state !== 'bye') || h.byeDone && h.state !== 'bye') { this.goLeave(p); return; }
        tx = h.x; tz = h.z; tLv = h.lv; F = h.q ? h.q.field : this.fieldExit; near = 6; radius = -1;
        if (Math.hypot(tx - p.x, tz - p.z) < 1.6 && tLv === p.lv) { p.vx *= 0.8; p.vz *= 0.8; return; }
      } else {
        tx = p.spot[0]; tz = p.spot[1]; tLv = goal === 'leave' ? this.entLv : p.lv;
        F = goal === 'wait' ? (p.wq ? p.wq.field : null) : this.fieldEnt; near = 7; radius = goal === 'leave' ? 1.5 : 0.6; onArrive = () => this.arriveEscort(p);
      }
    } else if (goal === 'spot') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv || p.lv; F = p.nav; near = 10; radius = 0.6; onArrive = () => this.arriveSpot(p); }
    else if (goal === 'venue') { tx = p.venue.door[0]; tz = p.venue.door[1]; tLv = p.venue.lv; F = p.venue.field; radius = 0.9; onArrive = () => this.arriveVenue(p); }
    else if (goal === 'gspot') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv; F = this.meetField; near = 10; radius = 0.6; onArrive = () => { p.state = 'await'; p.vx = p.vz = 0; p.awaitT = this.t; if (p.greeter) p.tReady = this.t; }; }
    else if (goal === 'meet') { const g2 = p.meet.g; if (!g2 || g2.state === 'gone') { p.goal = 'exit'; return; } if (p.meetFor !== g2) { p.meetFor = g2; p.spot = [g2.x, g2.z]; } tx = p.spot[0]; tz = p.spot[1]; tLv = g2.lv; F = this.meetField; near = 10; radius = 1.4; onArrive = () => this.greetNow(p); }
    else if (goal === 'claim') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv; F = p.nav; near = 10; radius = 0.5; onArrive = () => this.arriveClaim(p); }
    else if (goal === 'exit' && p.arr) { F = this.fieldArrExit; tLv = this.arrExitLv; let bd = Infinity; for (const e of this.arrExitPts) { const d = Math.hypot(e[0] - p.x, e[1] - p.z); if (d < bd) { bd = d; tx = e[0]; tz = e[1]; } } if (tx == null) { tx = p.x; tz = p.z; } radius = 1.3; onArrive = () => this.arrExit(p); }
    else if (goal === 'exit') { F = this.fieldExit; tLv = this.exitLv; let bd = Infinity; for (const e of this.exitPts) { const d = Math.hypot(e[0] - p.x, e[1] - p.z); if (d < bd) { bd = d; tx = e[0]; tz = e[1]; } } if (tx == null) { tx = p.x; tz = p.z; } radius = 1.3; onArrive = () => { p.state = 'gone'; p.tExit = this.t; this.removed = true; this.done.push(p); }; }
    else { F = p.q.field; tx = p.q.g.entry[0]; tz = p.q.g.entry[1]; tLv = p.q.lv; onArrive = () => this.joinQueue(p); if (p.q.overflow.length) radius = this.overflowSlot(p.q, p.q.overflow.length)[4] + 1.2; }
    const same = tLv === p.lv;
    const d = Math.hypot(tx - p.x, tz - p.z);
    if (same && radius > 0 && d < radius) { p.path = null; p.xpath = null; onArrive(); return; }
    const field = this.fld(F, p);
    const k = g.idx(p.x, p.z);
    // another floor: take the stairs, escalator or lift the flow field leads to
    if (!same) {
      const ports = this.portalsOf(F, p);
      if (ports && k >= 0 && field) for (const po of ports) if (Math.hypot(po.entry[0] - p.x, po.entry[1] - p.z) < 1.1 && field.dist[k] <= po.seed + 4) { this.boardConnector(p, po); return; }
    }
    // landside → airside: the goodbye with well-wishers happens on the way
    if (!p.escort && p.escortP && !p.byeDone && (goal === 'queue' || goal === 'exit') && (!p.cur || !LANDSIDE[p.cur.kind]) && same && field && k >= 0 && field.dist[k] < Infinity) {
      if (this.checkBye(p, field.dist[k] * CELL)) return;
    }
    if (same && (p.escort ? goal === 'wait' : (goal === 'spot' || goal === 'venue' || goal === 'claim' || goal === 'gspot' || goal === 'meet'))) {
      // last stretch: plan a path around benches and other obstacles
      const tgt = goal === 'venue' ? p.venue.door : p.spot;
      if (p.pathFor !== tgt) { const fd = field && k >= 0 ? field.dist[k] : Infinity; if (d < 35 || fd < 6) { p.pathFor = tgt; p.path = g.astar(p.x, p.z, tx, tz, 30000); p.pi = 0; } }
      if (p.path && p.pathFor === tgt) {
        while (p.pi < p.path.length && Math.hypot(p.path[p.pi][0] - p.x, p.path[p.pi][1] - p.z) < 0.6) p.pi++;
        if (p.pi < p.path.length) { tx = p.path[p.pi][0]; tz = p.path[p.pi][1]; near = Infinity; }
      }
      if (d < 1.3 && p.seat) { const v = Math.min(d, p.speed * 0.5 * dt); p.x += (p.spot[0] - p.x) / d * v; p.z += (p.spot[1] - p.z) / d * v; return; }
    }
    // no progress for a while (wedged against an obstacle or a crowd): re-plan once, then settle where they are
    if (!p.chk || this.t - p.chk.t > 5) {
      const moved = p.chk ? Math.hypot(p.x - p.chk.x, p.z - p.chk.z) : 9;
      p.stuckN = moved < 0.4 ? (p.stuckN || 0) + 1 : 0; p.chk = { t: this.t, x: p.x, z: p.z };
      if (p.stuckN >= 3 && p.stuckN % 2 === 1) { p.sideUntil = this.t + 3; p.sideAng = (this.rnd() < 0.5 ? -1 : 1) * (0.9 + this.rnd() * 0.8); } // wriggle free
      // caught in a corner the flow field leads into (bench rows, pillars): plan a path round it and follow that for a while
      if (p.stuckN >= 3 && same && (goal === 'queue' || goal === 'exit') && !p.rescue) { const pa = g.astar(p.x, p.z, tx, tz, 40000); if (pa && pa.length) { p.rescue = pa; p.ri = 0; p.rescueUntil = this.t + 40; } }
      if (p.stuckN >= 2 && same) {
        if (p.stuckN >= 3 && d < 6 && goal === 'claim') { p.stuckN = 0; p.path = null; this.arriveClaim(p); return; }
        if (p.stuckN >= 3 && d < 8 && (goal === 'gspot' || goal === 'meet')) { p.stuckN = 0; p.path = null; onArrive(); return; }
        if (p.stuckN === 2 && (goal === 'spot' || goal === 'venue' || goal === 'claim' || goal === 'meet' || goal === 'gspot' || (p.escort && goal === 'wait'))) { p.path = g.astar(p.x + (this.rnd() - 0.5), p.z + (this.rnd() - 0.5), p.goal === 'venue' ? p.venue.door[0] : p.spot[0], p.goal === 'venue' ? p.venue.door[1] : p.spot[1], 30000); p.pi = 0; }
        else if (p.stuckN >= 3 && d < 10) {
          p.stuckN = 0; p.path = null;
          if (goal === 'venue') { this.arriveVenue(p); return; }
          if (goal === 'spot' || (p.escort && goal === 'wait')) { p.escort ? this.freeSeat(p) : this.freeSeatP(p); p.spot = [p.x, p.z]; onArrive(); return; }
          if (goal === 'queue' && d < 6) { onArrive(); return; }
          // wedged against the queue's own spill-over crowd: join it where it is (the crowd can stretch round benches)
          if (goal === 'queue' && p.q.overflow.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 3)) { onArrive(); return; }
        }
      }
    }
    if (p.xpath) { // the unit's exit path first
      const xp = p.xpath;
      if (xp.lv !== p.lv || this.t > xp.until || p.stuckN >= 4) p.xpath = null;
      else { while (xp.i < xp.pts.length && Math.hypot(xp.pts[xp.i][0] - p.x, xp.pts[xp.i][1] - p.z) < 0.9) xp.i++; if (xp.i < (xp.end || xp.pts.length)) { tx = xp.pts[xp.i][0]; tz = xp.pts[xp.i][1]; near = Infinity; } else p.xpath = null; }
    }
    if (p.rescue) { // following a planned path out of a dead end
      if (!same || this.t > p.rescueUntil || (goal !== 'queue' && goal !== 'exit')) p.rescue = null;
      else { while (p.ri < p.rescue.length && Math.hypot(p.rescue[p.ri][0] - p.x, p.rescue[p.ri][1] - p.z) < 0.6) p.ri++; if (p.ri < p.rescue.length) { tx = p.rescue[p.ri][0]; tz = p.rescue[p.ri][1]; near = Infinity; } else p.rescue = null; }
    }
    const dT = Math.hypot(tx - p.x, tz - p.z);
    let dx, dz;
    if ((same && dT < near) || !field || k < 0 || !(field.dist[k] < Infinity) || field.dist[k] === 0 && same) { dx = (tx - p.x) / (dT || 1); dz = (tz - p.z) / (dT || 1); }
    else { dx = field.dir[2 * k]; dz = field.dir[2 * k + 1]; if (dx === 0 && dz === 0) { dx = (tx - p.x) / (dT || 1); dz = (tz - p.z) / (dT || 1); } }
    this.moveParty(p, dx, dz, dt, g);
  };
  Sim.prototype.moveParty = function (p, dx, dz, dt, g) {
    if (g.isBlocked(p.x, p.z)) { // standing up from a bench, or nudged into an obstacle: step out to the nearest free spot
      const k = g.nearestFree(p.x, p.z); if (k >= 0) { const nx = (k % g.cols + 0.5) * CELL, nz = (((k / g.cols) | 0) + 0.5) * CELL; if (Math.hypot(nx - p.x, nz - p.z) < 3) { p.x = nx; p.z = nz; } }
    }
    // separation from nearby parties on the same floor
    let sx = 0, sz = 0, kr = 0;
    const cs = this.hashCell, ci = (p.x / cs) | 0, cj = (p.z / cs) | 0, act = this.active, nx = this.hnext, off = (p.li || 0) * this.hcols * this.hrows;
    const rp = 0.45 + 0.15 * (p.size - 1) + (p.trolley ? 0.25 : 0);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= this.hcols || j >= this.hrows) continue;
      for (let o = this.hhead[off + j * this.hcols + i]; o >= 0; o = nx[o]) {
        const q = act[o]; if (q === p) continue;
        const ex = p.x - q.x, ez = p.z - q.z, d = Math.hypot(ex, ez) || 0.01;
        const rq = 0.45 + 0.15 * (q.size - 1) + (q.trolley ? 0.25 : 0), R = rp + rq + 0.35;
        if (d < R) { const f = (R - d) / R; sx += ex / d * f; sz += ez / d * f; }
        // someone coming the other way within a few metres: both drift to their right, so opposing streams form lanes
        if (d < 4 && (q.vx * dx + q.vz * dz) < -0.3 && (ex * dx + ez * dz) < 0) { kr += (4 - d) / 4; }
      }
    }
    const sp = p.speed * (p.bodyF || 1); // held up when its people are held up
    if (kr > 0) { const k = Math.min(1, kr) * 0.35; sx += -dz * k; sz += dx * k; }
    // someone standing right in the way: step round them, mostly on the right
    const sl = Math.hypot(sx, sz);
    if (sl > 0.05 && (sx * dx + sz * dz) < -0.3 * sl) { const sg = (p.id % 5) ? 1 : -1; sx += -dz * sg * sl * 0.9; sz += dx * sg * sl * 0.9; }
    if (p.sideUntil > this.t) { const a = p.sideAng, c = Math.cos(a), s2 = Math.sin(a); const rx = dx * c - dz * s2, rz = dx * s2 + dz * c; dx = rx; dz = rz; }
    let vx = dx * sp + sx * 1.6, vz = dz * sp + sz * 1.6;
    const vl = Math.hypot(vx, vz); if (vl > sp * 1.1) { vx *= sp * 1.1 / vl; vz *= sp * 1.1 / vl; }
    p.vx += (vx - p.vx) * Math.min(1, dt * 5); p.vz += (vz - p.vz) * Math.min(1, dt * 5);
    const nxp = p.x + p.vx * dt, nzp = p.z + p.vz * dt;
    if (!g.isBlocked(nxp, nzp)) { p.x = nxp; p.z = nzp; }
    else if (!g.isBlocked(nxp, p.z)) { p.x = nxp; p.vz *= 0.5; }
    else if (!g.isBlocked(p.x, nzp)) { p.z = nzp; p.vx *= 0.5; }
    else if (g.isBlocked(p.x, p.z)) { p.x += dx * sp * dt; p.z += dz * sp * dt; } // stuck inside an obstacle: push along the field
    const hl = Math.hypot(p.vx, p.vz); if (hl > 0.15) { p.hx += (p.vx / hl - p.hx) * Math.min(1, dt * 6); p.hz += (p.vz / hl - p.hz) * Math.min(1, dt * 6); const n = Math.hypot(p.hx, p.hz) || 1; p.hx /= n; p.hz /= n; }
  };

  // ---- stairs, escalators, lifts
  Sim.prototype.boardConnector = function (p, po) {
    p.state = 'conn'; p.conn = { c: po.c, dir: po.dir, po, t: this.t }; p.vx = p.vz = 0; po.c.wait[po.dir].push(p);
  };
  Sim.prototype.stepConnWait = function (p) {
    const cc = p.conn, c = cc.c, o = c.o, w = c.wait[cc.dir];
    if (o.kind === 'lift') {
      if (this.t < c.dep[cc.dir]) return;
      // the car leaves: fill it in arrival order
      let load = 0; const go = [];
      while (w.length && load + w[0].size <= o.capacity) { const q = w.shift(); load += q.size; go.push(q); }
      for (const q of go) this.startRide(q, o.cycle * 0.4);
      while (c.dep[cc.dir] <= this.t) c.dep[cc.dir] += o.cycle;
      return;
    }
    if (w[0] !== p || this.t < c.next[cc.dir]) return;
    w.shift(); c.next[cc.dir] = this.t + o.headway * p.size * (p.trolley ? 2 : 1);
    this.startRide(p, o.len / (o.speed || 0.5));
  };
  Sim.prototype.startRide = function (p, dur) {
    const cc = p.conn, c = cc.c, po = cc.po; c.riders[cc.dir] += p.size; c.waits.push(this.t - cc.t);
    p.state = 'ride'; p.ride = { t0: this.t, t1: this.t + dur, a: [p.x, p.z, this.elev[p.lv] || 0], b: [po.exit[0], po.exit[1], this.elev[po.toLv] || 0], toLv: po.toLv };
    if (c.o.kind === 'lift') { const ctr = [c.o.x, c.o.z]; p.ride.mid = ctr; }
  };
  Sim.prototype.stepRide = function (p) {
    const r = p.ride, f = Math.min(1, (this.t - r.t0) / (r.t1 - r.t0));
    if (r.mid) { // lift: step into the car, ride, step out
      const ph = f < 0.15 ? 0 : f > 0.85 ? 2 : 1;
      if (ph === 0) { p.x = r.a[0] + (r.mid[0] - r.a[0]) * f / 0.15; p.z = r.a[1] + (r.mid[1] - r.a[1]) * f / 0.15; p.elev = r.a[2]; }
      else if (ph === 1) { p.x = r.mid[0]; p.z = r.mid[1]; p.elev = r.a[2] + (r.b[2] - r.a[2]) * (f - 0.15) / 0.7; }
      else { p.x = r.mid[0] + (r.b[0] - r.mid[0]) * (f - 0.85) / 0.15; p.z = r.mid[1] + (r.b[1] - r.mid[1]) * (f - 0.85) / 0.15; p.elev = r.b[2]; }
    } else { p.x = r.a[0] + (r.b[0] - r.a[0]) * f; p.z = r.a[1] + (r.b[1] - r.a[1]) * f; p.elev = r.a[2] + (r.b[2] - r.a[2]) * f; const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l; }
    if (f >= 1) { p.lv = r.toLv; p.li = this.lvIndex[p.lv] || 0; p.elev = r.b[2]; p.state = 'walk'; p.ride = null; p.conn = null; p.path = null; p.pathFor = null; p.stuck = 0; }
  };

  // spill-over stands in a half-ring blob in front of the queue entry, on free floor only
  Sim.prototype.overflowSlot = function (q, k) {
    if (!q.slots) {
      const e = q.g.entry, o = q.g.entryOut, ol = Math.hypot(o[0], o[1]) || 1, ux = o[0] / ol, uz = o[1] / ol, g = this.G(q.lv), out = [];
      for (let r = 0.7; r < 22 && out.length < 400; r += 0.85) {
        const n = Math.max(1, Math.floor(Math.PI * r / 0.85));
        for (let i = 0; i <= n; i++) {
          const a = -Math.PI / 2 + Math.PI * i / n, c = Math.cos(a), sn = Math.sin(a);
          const x = e[0] + (ux * c - uz * sn) * r, z = e[1] + (uz * c + ux * sn) * r;
          if (g.isBlocked(x, z)) continue;
          let inQ = false; for (const q2 of this.queues) if (q2 !== q && q2.lv === q.lv && queueDist(q2.o, x, z) < 0.4) { inQ = true; break; }
          if (!inQ) out.push([x, z, -ux, -uz, r]);
        }
      }
      if (!out.length) out.push([e[0], e[1], -ux, -uz, 0]);
      q.slots = out;
    }
    return q.slots[Math.min(k, q.slots.length - 1)];
  };
  Sim.prototype.stepOverflow = function (p, dt) {
    const s = this.overflowSlot(p.q, p.oslot); const dx = s[0] - p.x, dz = s[1] - p.z, d = Math.hypot(dx, dz);
    if (d > 0.05) { const v = Math.min(d, p.speed * 0.7 * dt); p.x += dx / d * v; p.z += dz / d * v; }
    p.hx += (s[2] - p.hx) * 0.1; p.hz += (s[3] - p.hz) * 0.1;
  };

  Sim.prototype.area = function (p) {
    if (p.escort) return 'escort';
    if (p.arr) return 'arrivals';
    const k = p.cur ? p.cur.kind : p.route[p.stage];
    if (p.stage < 0 || LANDSIDE[k] || k === undefined && p.stage <= 0) return 'landside';
    if (k === 'apv' || k === 'security' || k === 'egate' || k === 'passport' || k === 'passport-eu') return 'checks';
    if (p.state === 'inside') return 'venue';
    return 'airside';
  };
  Sim.prototype.sample = function () {
    this.lastSample = this.t;
    this.samples.t.push(this.t); let hall = 0, esc = 0, land = 0, chk = 0, air = 0, arr = 0, gw = 0;
    for (const z of this.zones) { z.now = 0; z.seatedNow = 0; }
    for (const p of this.active) {
      hall += p.size; if (p.escort) { esc += p.size; continue; }
      if (p.greeter) { gw += p.size; continue; }
      const a = this.area(p); if (a === 'arrivals') { arr += p.size; continue; } if (a === 'landside') land += p.size; else if (a === 'checks') chk += p.size; else air += p.size;
      if (a === 'venue') this.venueNow = (this.venueNow || 0) + p.size;
      if (p.state === 'dwell' && p.zone) { p.zone.now += p.size; if (p.seated) p.zone.seatedNow += p.size; }
    }
    for (const z of this.zones) { z.peak = Math.max(z.peak, z.now); z.peakSeated = Math.max(z.peakSeated, z.seatedNow); }
    this.samples.arrivals.push(arr); this.samples.welcomers.push(gw); this.greet.peak = Math.max(this.greet.peak, gw); this.samples.hall.push(hall); this.samples.esc.push(esc); this.samples.landside.push(land); this.samples.checks.push(chk); this.samples.airside.push(air);
    for (const q of this.queues) { this.samples.queues[q.id].pax.push(q.paxNow || 0); this.samples.queues[q.id].over.push(q.overNow || 0); }
  };

  // world positions of everything a party carries
  Sim.prototype.partyItems = function (p, cb) {
    if (p.state === 'queue') {
      const g = p.q.g, f = p.formQ;
      for (const it of f.items) { const a = pathAt(g, p.s - it.ds); cb(it.t, a[0] - a[3] * it.lat, a[1] + a[2] * it.lat, a[2], a[3], it); }
      return;
    }
    const f = p.formF, hx = p.hx, hz = p.hz, mp = p.memPos;
    const off = (p.state === 'service' || p.state === 'toServer') ? 0.55 : (p.state === 'walk' ? 0.3 : 0.5);
    if (!mp) { for (const it of f.items) { const ds = it.ds - off; cb(it.t, p.x - hx * ds - hz * it.lat, p.z - hz * ds + hx * it.lat, hx, hz, it); } return; }
    // some members are somewhere of their own (at a booth, on a separate seat, at the toilets): their person and what they carry are drawn there
    const me = f.me || (f.me = (() => { const o = {}; for (const it of f.items) if (it.t === 0) o[it.m] = it; return o; })());
    for (const it of f.items) {
      const m = it.t === 0 ? it.m : it.o, q = m != null ? mp[m] : null;
      if (q && q.hidden) continue;
      if (q) { const b = me[m], ds = it.ds - b.ds, lat = it.lat - b.lat; cb(it.t, q.x - q.hx * ds - q.hz * lat, q.z - q.hz * ds + q.hx * lat, q.hx, q.hz, it); }
      else { const ds = it.ds - off; cb(it.t, p.x - hx * ds - hz * it.lat, p.z - hz * ds + hx * it.lat, hx, hz, it); }
    }
  };

  // ---------- bodies: each person as an individual on top of the party model
  // The party model decides where a group is heading and where each member should be; the body layer moves each person
  // there while keeping a personal distance from strangers (about 0.75 m), a closer one inside their own group (0.45 m)
  // and in queues (0.5 m), sliding along walls rather than through them. Walking groups go side by side when there is
  // room, a three walk in a shallow V with the middle one a little behind, and fall into single file when it is crowded.
  const PIN = { service: 1, ride: 1, claim: 1, conn: 1, vqueue: 1, toServer: 1, through: 1, greet: 1, bye: 1 };
  const BODY_R = { stranger: 0.75, group: 0.45, queue: 0.5 };
  Sim.prototype.stepBodies = function (dt) {
    const list = this.bList || (this.bList = []); list.length = 0;
    const LN = this.bLvN || (this.bLvN = {});
    // 1. where each person should be (a party that has not moved since the last step keeps its targets)
    for (const p of this.active) {
      if (p.state === 'gone') continue;
      let bs = p.body; if (!bs) bs = p.body = [];
      if (p.state === 'ride') { bs.length = 0; p.bKey = null; continue; }
      const mp = p.memPos, lv = p.lv, ln = LN[lv] != null ? LN[lv] : (LN[lv] = Object.keys(LN).length);
      const key = p.state === 'queue' ? p.s : p.x * 7.31 + p.z * 3.17 + p.hx * 1.3 + p.hz;
      const bk = p.bk || (p.bk = { key: NaN, state: '', seat: false, size: -1, mp: null, mpN: 0 });
      const mpN = mp ? Object.keys(mp).length : 0; // seats taken one by one stay put; members on the move never do
      const still = (!mp || (p.state === 'dwell' && bk.mp === mp && bk.mpN === mpN)) && !p.trip && bk.key === key && bk.state === p.state && bk.seat === !!p.seated && bk.size === bs.length;
      bk.key = key; bk.state = p.state; bk.seat = !!p.seated; bk.size = bs.length; bk.mp = mp; bk.mpN = mpN;
      if (!still) {
        const walkF = p.state === 'walk' && !mp && !p.trolley && p.size >= 2 && p.size <= 4 && !p.escort;
        const pinP = !!PIN[p.state] || !!p.seated, qP = p.state === 'queue' || p.state === 'overflow';
        const f = p.state === 'queue' ? p.formQ : p.formF;
        const people = f.people || (f.people = f.items.filter(it => it.t === 0));
        const off = (p.state === 'service' || p.state === 'toServer') ? 0.55 : (p.state === 'walk' ? 0.3 : 0.5);
        const me = mp ? (f.me || (f.me = (() => { const o = {}; for (const it of f.items) if (it.t === 0) o[it.m] = it; return o; })())) : null;
        for (const it of people) {
          const m = it.m || 0, q = mp && mp[m];
          let x, z, hx, hz;
          if (q && q.hidden) { bs[m] = null; continue; }
          if (p.state === 'queue') { const a = pathAt(p.q.g, p.s - it.ds); x = a[0] - a[3] * it.lat; z = a[1] + a[2] * it.lat; hx = a[2]; hz = a[3]; }
          else if (q) { x = q.x; z = q.z; hx = q.hx; hz = q.hz; }
          else { const ds = it.ds - off; hx = p.hx; hz = p.hz; x = p.x - hx * ds - hz * it.lat; z = p.z - hz * ds + hx * it.lat; }
          let b = bs[m];
          if (!b) b = bs[m] = { x, z, hx, hz, vx: 0, vz: 0, lv, ln, ox: 0, oz: 0, p, m, sleep: 0 };
          b.tx = x; b.tz = z; b.thx = hx; b.thz = hz; b.dx0 = x; b.dz0 = z;
          b.pin = pinP || !!(q && (q.seated || q.state === 'service' || q.state === 'toServer' || q.state === 'gone')) || (p.trip && p.trip.m === m && p.trip.state === 'in');
          b.q = qP || (q && !q.state && !q.seated && p.state === 'split');
          if (b.lv !== lv) { b.lv = lv; b.ln = ln; b.x = x; b.z = z; }
          b.sleep = 0;
        }
        if (walkF) {
          const hx = p.hx, hz = p.hz, n = p.size, crowd = p.crowd || 0;
          for (let m = 0; m < n; m++) {
            const b = bs[m]; if (!b) continue; let ds, lat;
            if (crowd >= 5) { ds = m * 0.8; lat = 0; }
            else if (n <= 3 || crowd >= 3) { const k = Math.min(n, 3); const c = m % k; lat = (c - (k - 1) / 2) * 0.62; ds = (k === 3 && c === 1 ? 0.22 : 0) + Math.floor(m / k) * 0.75; }
            else { lat = ((m % 2) - 0.5) * 0.62; ds = Math.floor(m / 2) * 0.75; }
            b.tx = p.x - hx * (ds - 0.05) - hz * lat; b.tz = p.z - hz * (ds - 0.05) + hx * lat;
          }
        }
      }
      for (const b of bs) if (b) list.push(b);
    }
    // 2. flat hash of 1 m cells per floor
    const W = this.bW || (this.bW = Math.ceil(Math.max(...Object.values(this.grids).map(g => g.cols * CELL), 1)) + 2), H = this.bH || (this.bH = Math.ceil(Math.max(...Object.values(this.grids).map(g => g.rows * CELL), 1)) + 2);
    const nL = Math.max(1, Object.keys(LN).length), size = W * H * nL;
    if (!this.bHead || this.bHead.length < size) this.bHead = new Int32Array(size);
    if (!this.bNext || this.bNext.length < list.length) this.bNext = new Int32Array(Math.max(1024, list.length * 2));
    const head = this.bHead, next = this.bNext; head.fill(-1, 0, size);
    const cell = (b) => { let i = Math.floor(b.x), j = Math.floor(b.z); if (i < 0) i = 0; else if (i >= W) i = W - 1; if (j < 0) j = 0; else if (j >= H) j = H - 1; return (b.ln * H + j) * W + i; };
    for (let k = 0; k < list.length; k++) { const c = cell(list[k]); next[k] = head[c]; head[c] = k; }
    // 3. move: towards the target, away from people too close, along walls
    const tau = 0.45, maxN = 7, R2 = 0.75 * 0.75; this.bTick = (this.bTick || 0) + 1;
    for (let k = 0; k < list.length; k++) {
      const b = list[k], p = b.p;
      const ex = b.tx - b.x, ez = b.tz - b.z, ed = Math.hypot(ex, ez);
      if (b.pin || ed > 2.0) { b.x = b.tx; b.z = b.tz; b.hx = b.thx; b.hz = b.thz; b.vx = b.vz = 0; b.ox = b.x - b.dx0; b.oz = b.z - b.dz0; continue; }
      if (b.q && b.p.state === 'queue') { // in a queue lane: the queue keeps the spacing; just follow the line smoothly
        const a = Math.min(1, dt / 0.3); b.x += ex * a; b.z += ez * a; b.vx = ex * a / dt; b.vz = ez * a / dt; b.hx = b.thx; b.hz = b.thz; b.ox = b.x - b.dx0; b.oz = b.z - b.dz0; continue;
      }
      if (b.sleep > 3) { // standing still where they want to be: only someone on the move nearby wakes them (checked every 4th step)
        if (((k + this.bTick) & 3) !== 0) continue;
        let near = false; const i0 = Math.floor(b.x), j0 = Math.floor(b.z);
        for (let j = j0 - 1; j <= j0 + 1 && !near; j++) for (let i = i0 - 1; i <= i0 + 1 && !near; i++) { if (i < 0 || j < 0 || i >= W || j >= H) continue; for (let o = head[(b.ln * H + j) * W + i]; o >= 0; o = next[o]) { const q = list[o]; if (q === b || q.sleep > 3 || q.pin || q.p === b.p) continue; const dx = b.x - q.x, dz = b.z - q.z; if (dx * dx + dz * dz < R2) { near = true; break; } } }
        if (!near) continue; b.sleep = 0;
      }
      let vx = ex / tau, vz = ez / tau, crowd = 0; const wantCrowd = b.m === 0 && p.state === 'walk';
      const i0 = Math.floor(b.x), j0 = Math.floor(b.z);
      for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        for (let o = head[(b.ln * H + j) * W + i]; o >= 0; o = next[o]) {
          const q = list[o]; if (q === b) continue;
          const dx = b.x - q.x, dz = b.z - q.z, d2 = dx * dx + dz * dz; if (d2 > (wantCrowd ? 6.25 : 0.5625)) continue;
          const d = Math.sqrt(d2), op = q.p, same = op === p || p.host === op || op.host === p || (p.meet && p.meet === op.meet);
          if (!same) crowd++;
          const R = same ? BODY_R.group : (b.q && q.q) ? BODY_R.queue : BODY_R.stranger;
          if (d < R && d > 1e-4) { const f = 1.6 * (R - d) / R * (q.pin ? 1.4 : 1); vx += dx / d * f; vz += dz / d * f; }
          else if (d <= 1e-4) vx += (p.id % 2 ? 0.3 : -0.3);
        }
      }
      if (b.m === 0) p.crowd = Math.min(maxN, crowd);
      const vmax = ((p.mem && p.mem[b.m] && p.mem[b.m].spd) || p.speed || 1.3) * 1.5 + 0.3, vl = Math.hypot(vx, vz); if (vl > vmax) { vx *= vmax / vl; vz *= vmax / vl; }
      let nx = b.x + vx * dt, nz = b.z + vz * dt; const g = this.G(b.lv);
      if (!b.q && !g.isBlocked(b.tx, b.tz) && g.isBlocked(nx, nz)) { if (!g.isBlocked(nx, b.z)) nz = b.z; else if (!g.isBlocked(b.x, nz)) nx = b.x; else { nx = b.x; nz = b.z; } }
      b.vx = (nx - b.x) / dt; b.vz = (nz - b.z) / dt; b.x = nx; b.z = nz;
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0.25 && !b.q) { const w = Math.min(1, sp / 0.8) * 0.6; let hx = b.thx * (1 - w) + b.vx / sp * w, hz = b.thz * (1 - w) + b.vz / sp * w; const l = Math.hypot(hx, hz) || 1; b.hx = hx / l; b.hz = hz / l; }
      else { b.hx = b.thx; b.hz = b.thz; }
      b.sleep = sp < 0.25 && p.state !== 'walk' ? b.sleep + 1 : 0; // settled (small jostling doesn't count)
      b.ox = b.x - b.dx0; b.oz = b.z - b.dz0;
    }
    // a group only walks on as fast as its members can: if someone is held up by other people, the group slows
    for (const p of this.active) {
      const bs = p.body; if (!bs || p.state !== 'walk') { p.bodyF = 1; continue; }
      let lag = 0; for (const b of bs) if (b && !b.pin) { const l = (b.tx - b.x) * p.hx + (b.tz - b.z) * p.hz; if (l > lag) lag = l; }
      const ex = lag - p.speed * 0.45; // a body trails its target by speed × 0.45 s when nothing is in the way
      p.bodyF = Math.max(0.4, Math.min(1, 1 - (ex - 0.3) / 1.2));
    }
  };
  // what to draw for a party: like partyItems, but each person at their body and their luggage moved with them
  Sim.prototype.drawItems = function (p, cb) {
    const bs = p.body;
    if (!this.bodiesOn || !bs || !bs.length) return this.partyItems(p, cb);
    this.partyItems(p, (t, x, z, hx, hz, it) => {
      if (t === 0) { const b = bs[it.m || 0]; if (b) return cb(0, b.x, b.z, b.hx, b.hz, it); return cb(t, x, z, hx, hz, it); }
      const b = it.o != null ? bs[it.o] : null;
      if (b) cb(t, x + b.ox, z + b.oz, hx, hz, it); else cb(t, x, z, hx, hz, it);
    });
  };
  Sim.prototype.comfortSample = function (interval) {
    // nearest stranger distance for each person; density per 2 m cell
    const pts = [], owner = [], inq = [];
    for (const p of this.active) {
      if (p.state === 'gone') continue; p.near = 9;
      if (p.state === 'ride') continue;
      this.drawItems(p, (t, x, z) => { if (t === 0) { pts.push(x, z); owner.push(p); inq.push(p.state === 'queue' || p.state === 'overflow'); } });
    }
    const n = owner.length; if (!n) return;
    const cs = 1, hc = Math.ceil(this.scn.hall.w / cs) + 1, hr = Math.ceil(this.scn.hall.d / cs) + 1;
    const nl = this.levels.length, head = new Int32Array(hc * hr * nl).fill(-1), nxt = new Int32Array(n), lo = new Int32Array(n);
    for (let i = 0; i < n; i++) { lo[i] = (this.lvIndex[owner[i].lv] || 0); const ci = Math.max(0, Math.min(hc - 1, pts[2 * i] | 0)), cj = Math.max(0, Math.min(hr - 1, pts[2 * i + 1] | 0)); const k = lo[i] * hc * hr + cj * hc + ci; nxt[i] = head[k]; head[k] = i; }
    const bub = this.P.bubble, C = this.comf;
    const dens = new Uint16Array(this.dlv * this.levels.length);
    for (let i = 0; i < n; i++) {
      const x = pts[2 * i], z = pts[2 * i + 1], ci = x | 0, cj = z | 0; let best = 9;
      for (let j = cj - 1; j <= cj + 1; j++) for (let ii = ci - 1; ii <= ci + 1; ii++) {
        if (ii < 0 || j < 0 || ii >= hc || j >= hr) continue;
        for (let o = head[lo[i] * hc * hr + j * hc + ii]; o >= 0; o = nxt[o]) { if (owner[o] === owner[i]) continue; const d = Math.hypot(pts[2 * o] - x, pts[2 * o + 1] - z); if (d < best) best = d; }
      }
      const p = owner[i]; if (best < p.near) p.near = best;
      if (inq[i]) { C.qSamples++; if (best < bub) C.qViol++; } else { C.hSamples++; if (best < bub) C.hViol++; }
      const di = Math.max(0, Math.min(this.dcols - 1, (x / 2) | 0)), dj = Math.max(0, Math.min(this.drows - 1, (z / 2) | 0));
      dens[lo[i] * this.dlv + dj * this.dcols + di]++;
    }
    for (let k = 0; k < dens.length; k++) {
      if (!dens[k]) continue; const d = dens[k] / 4;
      this.occ[k] += dens[k] * interval; if (d > this.dmax[k]) this.dmax[k] = d; if (d > this.P.densityLimit) this.over[k] += interval;
    }
  };

  Sim.prototype.runUntil = function (tEnd, budgetMs) {
    const dt = this.P.dt || 0.25, start = Date.now();
    while (this.t < tEnd) { this.step(dt); if (budgetMs && Date.now() - start > budgetMs) return false; }
    return true;
  };
  Sim.prototype.finished = function () { return this.t >= this.t1 && this.active.length === 0 || this.t >= this.t1 + 3 * 3600; };
  Sim.prototype.runToEnd = function () { const dt = this.P.dt || 0.25; while (!this.finished()) this.step(dt); };

  // ---------- results ----------
  Sim.prototype.results = function (opts) {
    opts = opts || {};
    const P = this.P, scn = this.scn;
    const everyone = this.done.concat(this.active).filter(p => !p.escort && !p.greeter), all = everyone.filter(p => !p.arr), arrAll = everyone.filter(p => p.arr);
    const stages = {}; const byAirline = {};
    for (const p of arrAll) for (const r of p.rec) { // arrivals' checks are reported apart from departures' (arr-passport, arr-claim, …)
      if (r.tDisp == null || r.tJoin == null) continue; const k = 'arr-' + r.kind, w = (r.tDisp - r.tJoin) / 60;
      const st = stages[k] || (stages[k] = { waits: [], pax: 0, parties: 0, svc: [] }); st.waits.push(w); st.pax += p.size; st.parties++; st.svc.push(r.dur || 0);
    }
    let late = 0, unserved = 0, failed = 0, pax = 0;
    for (const p of all) {
      pax += p.size;
      if (p.unserved) unserved += p.size;
      if (p.failed) failed += p.size;
      const f = this.flightById[p.f]; const cutoff = f ? hm(f.std) - (this.fp[f.id] ? this.fp[f.id].ciClose : P.ciClose) * 60 : Infinity;
      const recs = p.rec;
      let qwait = 0;
      for (const r of recs) {
        if (r.kind === 'wait' || r.tDisp == null || r.tJoin == null) continue;
        const w = (r.tDisp - r.tJoin) / 60;
        const st = stages[r.kind] || (stages[r.kind] = { waits: [], pax: 0, parties: 0, svc: [] });
        st.waits.push(w); st.pax += p.size; st.parties++; st.svc.push(r.dur);
        qwait += w;
      }
      const lastLand = recs.filter(r => LANDSIDE[r.kind]).pop();
      if (lastLand && lastLand.tEnd > cutoff) late += p.size;
      if (p.route.length && (p.state !== 'gone') && p.stage < p.route.length && this.t > cutoff) late += 0; // still in system counted below
      const a = byAirline[p.al] || (byAirline[p.al] = { pax: 0, sys: [], qwait: [] });
      a.pax += p.size; if (p.tExit) a.sys.push((p.tExit - p.tArr) / 60); if (p.route.length) a.qwait.push(qwait);
    }
    const stillIn = this.active.reduce((s, p) => s + (p.escort || p.arr ? 0 : p.size), 0);
    const stageOut = {};
    for (const k in stages) {
      const s = stages[k], tgt = P.targets[k] || (k.startsWith('arr-') ? P.targets[k.slice(4)] : null) || 15;
      stageOut[k] = { parties: s.parties, pax: s.pax, meanWait: +mean(s.waits).toFixed(2), p50: +pct(s.waits, 50).toFixed(2), p90: +pct(s.waits, 90).toFixed(2), p95: +pct(s.waits, 95).toFixed(2), maxWait: +Math.max(0, ...s.waits).toFixed(2), targetMin: tgt, withinTarget: +(s.waits.filter(w => w <= tgt).length / (s.waits.length || 1) * 100).toFixed(1), meanService: +(mean(s.svc) / 60).toFixed(2) };
    }
    const queues = this.queues.map(q => ({ id: q.id, name: q.o.name, kind: q.kind, lanes: q.o.lanes, laneLength: q.o.L, laneWidth: q.o.w, pathLength: +q.g.len.toFixed(1), capacityPax: q.o.capOverride || q.cap.pax, maxPax: q.maxPax, maxOverflowPax: q.maxOver, overflowPaxMinutes: +(q.overPaxSec / 60).toFixed(1), minutesOverflowing: +(q.fullSec / 60).toFixed(1) }));
    const resources = Object.keys(this.res).filter(id => !NO_QUEUE[this.res[id].skind]).map(id => { const r = this.res[id]; return { id, name: r.o.name, kind: r.kind, mode: r.mode, positions: r.servers.length, openHours: +(r.openT / 3600).toFixed(2), utilization: r.openT > 0 ? +(r.busy / r.openT * 100).toFixed(1) : 0, parties: r.served, pax: r.pax }; });
    const staffedHours = resources.filter(r => r.kind === 'counter' && r.mode === 'manual').reduce((s, r) => s + r.openHours, 0);
    const C = this.comf;
    const comfort = {
      bubbleM: P.bubble, densityLimit: P.densityLimit,
      queueShareBelowBubble: C.qSamples ? +(C.qViol / C.qSamples * 100).toFixed(1) : 0,
      hallShareBelowBubble: C.hSamples ? +(C.hViol / C.hSamples * 100).toFixed(1) : 0,
      maxDensity: +Math.max(0, ...this.dmax).toFixed(2),
      overDensityCellMinutes: +(this.over.reduce((a, b) => a + b, 0) / 60).toFixed(1)
    };
    const airlines = {};
    for (const k in byAirline) { const a = byAirline[k]; airlines[k] = { pax: a.pax, meanTimeInHall: +mean(a.sys).toFixed(1), p95TimeInHall: +pct(a.sys, 95).toFixed(1), meanQueueWait: +mean(a.qwait).toFixed(1), p95QueueWait: +pct(a.qwait, 95).toFixed(1) }; }
    const flights = scn.flights.map(f => {
      const fs = this.flightStats[f.id] || {}, T = this.ft[f.id] || {}, g = this.res[this.gateOf[f.id]];
      return { id: f.id, airline: f.airline, std: f.std, acType: f.acType || '', seats: flightSeats(f) || null, loadFactor: flightSeats(f) ? +((fs.pax || 0) / flightSeats(f)).toFixed(2) : null, overrides: Object.keys(f.over || {}).filter(k => f.over[k] !== '' && f.over[k] != null), gate: g ? g.o.name : '', schengen: f.schengen !== false, model: T.model, pax: fs.pax || 0, boarded: fs.boarded || 0, missed: fs.missed || 0, rejectedAtGate: fs.rejected || 0,
        firstScan: fs.first != null ? fmtT(fs.first).slice(0, 5) : '', lastScan: fs.last != null ? fmtT(fs.last).slice(0, 5) : '', boardingMin: fs.first != null ? +((fs.last - fs.first) / 60).toFixed(1) : 0, lastScanBeforeStdMin: fs.last != null ? +((T.std - fs.last) / 60).toFixed(1) : null };
    });
    const journey = all.filter(p => p.boarded).map(p => (p.tExit - p.tArr) / 60);
    const airsideWait = all.filter(p => p.boarded).map(p => { const w = p.rec.find(r => r.kind === 'wait'); return w && w.tEnd ? (w.tEnd - (w.tArr || w.tReq)) / 60 : 0; });
    const out = {
      simStart: fmtT(this.t0), simEnd: fmtT(this.t), passengers: pax, stillInHall: stillIn, lateAfterCutoff: late, unserved, rerouted: failed,
      boarded: flights.reduce((a, f) => a + f.boarded, 0), missedFlight: flights.reduce((a, f) => a + f.missed, 0), rejectedAtGate: flights.reduce((a, f) => a + f.rejectedAtGate, 0),
      journeyMin: { mean: +mean(journey).toFixed(1), p95: +pct(journey, 95).toFixed(1) }, airsideDwellMin: { mean: +mean(airsideWait).toFixed(1) },
      peakByArea: { landside: Math.max(0, ...this.samples.landside), checks: Math.max(0, ...this.samples.checks), airside: Math.max(0, ...this.samples.airside), arrivals: Math.max(0, ...this.samples.arrivals) },
      venues: this.venues.map(v => ({ id: v.o.id, name: v.o.name, kind: v.kind, level: v.lv, capacity: v.o.capacity, visitors: v.visits, peakInside: v.peak, turnedAway: v.full, spend: Math.round(v.spend), queueMeanMin: +mean(v.waits).toFixed(1), queueMaxMin: +Math.max(0, ...v.waits).toFixed(1),
        ...(v.kind === 'toilet' ? { ladies: { capacity: v.o.capF, peakInside: v.peakF, queueMeanMin: +mean(v.waitsF).toFixed(1), queueMaxMin: +Math.max(0, ...v.waitsF).toFixed(1) }, gents: { capacity: v.o.capM, peakInside: v.peakM, queueMeanMin: +mean(v.waitsM).toFixed(1), queueMaxMin: +Math.max(0, ...v.waitsM).toFixed(1) } } : {}) })),
      exitPaths: Object.values(this.pathStat || {}).map(x => Object.assign({}, x, { followedPct: x.offered ? Math.round(100 * x.followed / x.offered) : 0 })),
      connectors: this.conns.map(c => ({ id: c.o.id, name: c.o.name, kind: c.o.kind, from: c.o.from, to: c.o.to, ridersUp: c.riders.up, ridersDown: c.riders.down, meanWaitS: +mean(c.waits).toFixed(1), maxWaitS: +Math.max(0, ...c.waits).toFixed(1) })),
      goodbyes: this.byes || 0,
      zones: this.zones.map(z => ({ id: z.o.id, name: z.o.name, kind: z.o.kind, level: z.lv, seats: this.seats.filter(st => st.lv === z.lv && inRect(z.o, z.r, st.x, st.z)).length, peakPax: z.peak, peakSeated: z.peakSeated })),
      flights,
      peakInHall: Math.max(0, ...this.samples.hall), wellWishers: { total: this.esc.total, peakInHall: Math.max(0, ...this.samples.esc) }, staffedCounterHours: +staffedHours.toFixed(1),
      stages: stageOut, airlines, queues, resources, comfort,
      arrivals: this.arrivalResults(arrAll),
      operations: this.opsResults(),
      personas: Object.keys(this.pstats || {}).map(k => { const v = this.pstats[k]; return { id: k, name: (PERSONAS[k] || {}).name || k, pax: v.pax, toilet: v.visits.toilet || 0, shop: v.visits.shop || 0, food: v.visits.food || 0, lounge: v.visits.lounge || 0, spend: Math.round(v.spend), spendPerPax: v.pax ? +(v.spend / v.pax).toFixed(2) : 0 }; })
    };
    if (opts.series) out.series = { t: this.samples.t, hall: this.samples.hall, landside: this.samples.landside, checks: this.samples.checks, airside: this.samples.airside, arrivals: this.samples.arrivals, welcomers: this.samples.welcomers, wellWishers: this.samples.esc, queues: this.samples.queues };
    if (opts.grids) out.grids = { cell: 2, cols: this.dcols, rows: this.drows, levels: this.levels.map(l => l.id), occupancy: Array.from(this.occ, v => Math.round(v)), overLimitSec: Array.from(this.over, v => Math.round(v)), maxDensity: Array.from(this.dmax, v => +v.toFixed(2)) };
    return out;
  };

  // who used which desk and gate when, lanes opened on demand, breakdowns
  Sim.prototype.opsResults = function () {
    const nm = id => { const r = this.res[id]; return r ? (r.o.name || id) : id; }, hh = t => fmtT(t).slice(0, 5), end = this.t;
    const desks = []; for (const id in this.res) { const r = this.res[id]; if (r.alloc) desks.push({ id, name: nm(id), slots: r.alloc.map(a => ({ flight: a[2], from: hh(a[0]), to: hh(a[1]), t0: a[0], t1: a[1] })) }); }
    const gates = Object.keys(this.gateFlights || {}).map(id => ({ id, name: nm(id), slots: (this.gateFlights[id] || []).map(u => ({ flight: u[2], from: hh(u[0] + 1800), to: hh(u[1] - 600), t0: u[0] + 1800, t1: u[1] - 600 })) }));
    const staffing = this.queues.filter(q => q.staff).map(q => {
      const log = q.staff.log, dem = q.targets.filter(r => r.sched && r.sched.demand); let laneH = 0;
      for (let i = 0; i < log.length; i++) laneH += log[i][1] * (((i + 1 < log.length ? log[i + 1][0] : end) - log[i][0]) / 3600);
      return { id: q.id, kind: q.kind, units: dem.length, maxOpen: Math.max(0, ...log.map(l => l[1])), changes: log.length - 1, laneHours: +laneH.toFixed(1), steps: log.map(l => ({ t: l[0], at: hh(l[0]), open: l[1] })) };
    });
    const byUnit = {}; let downMin = 0, inOpen = 0;
    for (const b of this.breaks) { const t1 = Math.min(b.t1, end), m = Math.max(0, (t1 - b.t0) / 60); downMin += m; if (b.open) inOpen++; const u = byUnit[b.id] || (byUnit[b.id] = { id: b.id, name: b.name, kind: b.kind, count: 0, downMin: 0 }); u.count++; u.downMin += m; }
    return {
      deskAllocation: desks, deskShortfall: this.allocShort.slice(), gateAllocation: gates, staffing,
      breakdowns: { count: this.breaks.length, whileOpen: inOpen, downMin: Math.round(downMin), passengersHelped: this.breaks.reduce((a, b) => a + b.helped, 0), sentToDesk: this.rerouted || 0,
        events: this.breaks.map(b => ({ unit: b.name, kind: b.kind, position: b.pos + 1, from: hh(b.t0), to: hh(Math.min(b.t1, end)), min: Math.round((Math.min(b.t1, end) - b.t0) / 60), open: b.open, t0: b.t0, t1: b.t1 })),
        byUnit: Object.values(byUnit).map(u => Object.assign(u, { downMin: Math.round(u.downMin) })).sort((a, b) => b.downMin - a.downMin) }
    };
  };
  Sim.prototype.arrivalResults = function (arrAll) {
    const name = id => (this.res[id] && this.res[id].o.name) || id || '', hhmm = t => t == null ? '' : fmtT(t).slice(0, 5), m1 = v => +v.toFixed(1);
    const times = [], waits = []; let pax = 0, out = 0, customs = 0;
    for (const p of arrAll) { pax += p.size; if (p.exited) { out += p.size; for (let i = 0; i < p.size; i++) times.push((p.tExit - p.tArr) / 60); } const c = p.rec.find(r => r.kind === 'claim'); if (c) waits.push((c.tDisp - c.tJoin) / 60); if (p.rec.some(r => r.kind === 'customs')) customs += p.size; }
    return {
      passengers: pax, exited: out, stillInside: pax - out, customsChecked: customs,
      welcomers: { total: this.greet.total, metPassengers: this.greet.met, peakWaiting: this.greet.peak, meanWaitMin: m1(mean(this.greet.waits)), p95WaitMin: m1(pct(this.greet.waits, 95)) },
      doorToExitMin: { mean: m1(mean(times)), p95: m1(pct(times, 95)) }, waitForBagsMin: { mean: m1(mean(waits)), p95: m1(pct(waits, 95)) },
      flights: this.scn.arrivals.map(f => { const st = this.arrStats[f.id] || {}; return { id: f.id, airline: f.airline, sta: f.sta, schengen: f.schengen !== false, acType: f.acType || '', pax: st.pax || 0, door: name(st.door), carousel: name(st.carousel), bags: st.bags || 0,
        doorsOpen: hhmm(st.open), firstBag: hhmm(st.firstBag), lastBag: hhmm(st.lastBag), firstOut: hhmm(st.firstOut), lastOut: hhmm(st.lastOut), meanDoorToExitMin: m1(mean(st.times || [])), p95DoorToExitMin: m1(pct(st.times || [], 95)),
        meanWaitForBagsMin: m1(mean(st.bagWaits || [])), lastOutAfterStaMin: st.lastOut != null ? m1((st.lastOut - st.sta) / 60) : null, customsChecked: st.customs || 0 }; }),
      carousels: this.carousels.map(c => ({ id: c.o.id, name: c.o.name, flights: c.flights.length, bags: c.bags, mostFlightsAtOnce: c.maxFlights, peakPeople: c.peak, meanWaitForBagsMin: m1(mean(c.waits)), p95WaitForBagsMin: m1(pct(c.waits, 95)) }))
    };
  };

  const api = { parseHours, RELIAB, PERSONAS, DISPATCH, ARR_KEYS, flowOf, AC_TYPES, acInfo, FLIGHT_KEYS, flightParams, flightPax, flightSeats, isCustomQ, queueDist, queueToPath, offsetLine, VENUE_TYPES, CONNECTOR_TYPES, connectorPts, connectorRect, venueRect, venueDoor, lvOf, STATION_TYPES, KIND_NAMES, QUEUE_KINDS, AIRLINE_DEFAULTS, LANDSIDE, stationRect, stationPoints, zoneRect, OBJ_TYPES, objectRect, benchSeats, validateUnderlay, VERSION, create: (s, o) => new Sim(s, o), analyze, defaultScenario, normalize, queueGeometry, pathAt, counterRect, kioskRect, queueRect, counterServicePoints, kioskServicePoint, tf, toLocal, hm, fmtT, rectCorners, entrancePoint, exitPoint, mulberry32, formation };
  root.CheckinSim = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : this);
