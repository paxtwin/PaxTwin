// Cost and income for the simulated day: staff hours and equipment that the run actually used,
// against passenger charges, security charges and concession income from shops and food.
// Status 'preview': the method works on every run; the default rates are placeholders until the
// airport's own figures are entered (Global parameters → Cost and income, or the expert spreadsheet).

import { escapeHtml, table } from '@paxtwin/core';
import type { ParamSpec, ResultsSection, Results, Scenario, SimModule } from '@paxtwin/core';

export interface FinanceData {
  v: 1;
  currency: string;
  // staff costs, per staffed hour (employer cost: wage, social contributions, overhead)
  rateCheckin: number;        // check-in / bag drop agent
  rateSecurity: number;       // security screener
  staffPerLane: number;       // screeners per open security lane (X-ray operator, loader, body search …)
  rateBoarding: number;       // gate agent
  staffPerGate: number;
  ratePassport: number;       // border police (0 when paid by the state)
  // equipment, per unit per day (depreciation + maintenance + licences)
  kioskDay: number;
  sbdDay: number;
  laneDay: number;
  egateDay: number;
  // income
  paxCharge: number;          // passenger service charge per departing passenger
  securityCharge: number;     // security charge per departing passenger
  deskHourCharge: number;     // check-in desk rent to airlines / handlers, per desk-hour (0 if the airport handles)
  shopConcession: number;     // share of shop sales paid to the airport
  foodConcession: number;     // share of food & drink sales paid to the airport
}

export const FINANCE_DEFAULTS: FinanceData = {
  v: 1, currency: '€',
  rateCheckin: 28, rateSecurity: 32, staffPerLane: 4, rateBoarding: 28, staffPerGate: 2, ratePassport: 0,
  kioskDay: 15, sbdDay: 45, laneDay: 120, egateDay: 35,
  paxCharge: 14, securityCharge: 7, deskHourCharge: 0, shopConcession: 0.2, foodConcession: 0.15,
};

const P = (key: keyof FinanceData, label: string, unit: string, type: ParamSpec['type'], help: string, group: string): ParamSpec =>
  ({ key, label, unit, type, default: FINANCE_DEFAULTS[key] as number, help, group });

export const FINANCE_PARAMS: ParamSpec[] = [
  P('rateCheckin', 'Check-in / bag drop agent', '€/h', 'num', 'Employer cost per staffed hour', 'Staff'),
  P('rateSecurity', 'Security screener', '€/h', 'num', 'Employer cost per staffed hour', 'Staff'),
  P('staffPerLane', 'Screeners per open lane', 'people', 'num', 'Typically 3–5', 'Staff'),
  P('rateBoarding', 'Gate agent', '€/h', 'num', '', 'Staff'),
  P('staffPerGate', 'Agents per boarding gate', 'people', 'num', '', 'Staff'),
  P('ratePassport', 'Border police', '€/h', 'num', '0 when the state pays', 'Staff'),
  P('kioskDay', 'Bag tag kiosk', '€/day', 'num', 'Depreciation, maintenance, licences', 'Equipment'),
  P('sbdDay', 'Self bag drop', '€/day', 'num', '', 'Equipment'),
  P('laneDay', 'Security lane', '€/day', 'num', 'X-ray, walk-through, trays', 'Equipment'),
  P('egateDay', 'E-gate', '€/day', 'num', '', 'Equipment'),
  P('paxCharge', 'Passenger service charge', '€/dep. pax', 'num', 'From the airport charges list', 'Income'),
  P('securityCharge', 'Security charge', '€/dep. pax', 'num', '', 'Income'),
  P('deskHourCharge', 'Check-in desk rent', '€/desk-hour', 'num', '0 when the airport is the handler', 'Income'),
  P('shopConcession', 'Shop concession', '% of sales', 'pct', '', 'Income'),
  P('foodConcession', 'Food & drink concession', '% of sales', 'pct', '', 'Income'),
];

export interface FinanceLine { group: 'cost' | 'income'; item: string; basis: string; amount: number }
export interface FinanceResult { currency: string; lines: FinanceLine[]; cost: number; income: number; net: number; perDepPax: { cost: number; income: number; net: number }; depPax: number; placeholders: boolean }

/** The calculation, separate from the UI so the server and the tests use the same code. */
export function computeFinance(r: Results, f: FinanceData): FinanceResult {
  const lines: FinanceLine[] = [];
  const res = r.resources ?? [];
  const sum = (pred: (x: (typeof res)[number]) => boolean, val: (x: (typeof res)[number]) => number) => res.filter(pred).reduce((a, x) => a + val(x), 0);
  const staffed = (x: (typeof res)[number]) => (x.openHours || 0) * (x.positions || 1);
  const h1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-GB');

  const deskH = sum(x => x.kind === 'counter' && x.mode === 'manual', staffed);
  const sbdOpen = res.filter(x => x.kind === 'counter' && x.mode === 'sbd' && x.openHours > 0);
  const sbdAgentH = sbdOpen.length ? Math.max(...sbdOpen.map(x => x.openHours)) : 0; // one agent watches the bag drop bank while it is open
  const laneH = sum(x => x.kind === 'station' && x.mode === 'security', x => x.openHours || 0);
  const gateH = sum(x => x.kind === 'station' && x.mode === 'gate', x => x.openHours || 0);
  const passH = sum(x => x.kind === 'station' && (x.mode === 'passport' || x.mode === 'passport-eu' || x.mode === 'arr-passport'), staffed);

  lines.push({ group: 'cost', item: 'Check-in agents', basis: `${h1(deskH)} desk-hours × ${f.rateCheckin}`, amount: deskH * f.rateCheckin });
  if (sbdAgentH) lines.push({ group: 'cost', item: 'Bag drop attendant', basis: `${h1(sbdAgentH)} h × ${f.rateCheckin}`, amount: sbdAgentH * f.rateCheckin });
  lines.push({ group: 'cost', item: 'Security screeners', basis: `${h1(laneH)} lane-hours × ${f.staffPerLane} × ${f.rateSecurity}`, amount: laneH * f.staffPerLane * f.rateSecurity });
  if (gateH) lines.push({ group: 'cost', item: 'Gate agents', basis: `${h1(gateH)} gate-hours × ${f.staffPerGate} × ${f.rateBoarding}`, amount: gateH * f.staffPerGate * f.rateBoarding });
  if (f.ratePassport) lines.push({ group: 'cost', item: 'Border police', basis: `${h1(passH)} booth-hours × ${f.ratePassport}`, amount: passH * f.ratePassport });
  const count = (kind: string, mode?: string) => res.filter(x => x.kind === kind && (!mode || x.mode === mode) && x.openHours > 0).length;
  const eq: Array<[string, number, number]> = [['Bag tag kiosks', count('kiosk'), f.kioskDay], ['Self bag drops', count('counter', 'sbd'), f.sbdDay], ['Security lanes', count('station', 'security'), f.laneDay], ['E-gates', count('station', 'egate'), f.egateDay]];
  for (const [item, n, rate] of eq) if (n) lines.push({ group: 'cost', item, basis: `${n} in use × ${rate}/day`, amount: n * rate });

  const depPax = r.boarded || 0;
  lines.push({ group: 'income', item: 'Passenger service charge', basis: `${depPax.toLocaleString('en-GB')} boarded × ${f.paxCharge}`, amount: depPax * f.paxCharge });
  if (f.securityCharge) lines.push({ group: 'income', item: 'Security charge', basis: `${depPax.toLocaleString('en-GB')} × ${f.securityCharge}`, amount: depPax * f.securityCharge });
  if (f.deskHourCharge) lines.push({ group: 'income', item: 'Check-in desk rent', basis: `${h1(deskH)} desk-hours × ${f.deskHourCharge}`, amount: deskH * f.deskHourCharge });
  // template venues count as what they behave like (a pharmacy as a shop, a juice bar as food)
  const shop = (r.venues ?? []).filter(v => v.kind === 'shop' || v.like === 'shop').reduce((a, v) => a + (v.spend || 0), 0);
  const food = (r.venues ?? []).filter(v => v.kind === 'food' || v.like === 'food').reduce((a, v) => a + (v.spend || 0), 0);
  if (shop) lines.push({ group: 'income', item: 'Shop concessions', basis: `${Math.round(shop).toLocaleString('en-GB')} sales × ${Math.round(f.shopConcession * 100)} %`, amount: shop * f.shopConcession });
  if (food) lines.push({ group: 'income', item: 'Food & drink concessions', basis: `${Math.round(food).toLocaleString('en-GB')} sales × ${Math.round(f.foodConcession * 100)} %`, amount: food * f.foodConcession });

  const cost = lines.filter(l => l.group === 'cost').reduce((a, l) => a + l.amount, 0);
  const income = lines.filter(l => l.group === 'income').reduce((a, l) => a + l.amount, 0);
  const per = (v: number) => depPax ? Math.round(v / depPax * 100) / 100 : 0;
  const placeholders = (Object.keys(FINANCE_DEFAULTS) as Array<keyof FinanceData>).every(k => f[k] === FINANCE_DEFAULTS[k]);
  return { currency: f.currency, lines, cost, income, net: income - cost, perDepPax: { cost: per(cost), income: per(income), net: per(income - cost) }, depPax, placeholders };
}

function section(fr: FinanceResult): ResultsSection {
  const c = fr.currency, m = (v: number) => Math.round(v);
  const rows = fr.lines.map(l => [l.group === 'cost' ? 'Cost' : 'Income', l.item, l.basis, l.group === 'cost' ? -m(l.amount) : m(l.amount)]);
  const html = `${fr.placeholders ? '<p class="note"><b>Placeholder rates.</b> Enter the airport\'s own figures in Global parameters → Cost and income (or the expert spreadsheet) before using these numbers.</p>' : ''}`
    + `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:6px 0 10px">${[[m(fr.income).toLocaleString('en-GB') + ' ' + c, 'income'], [m(fr.cost).toLocaleString('en-GB') + ' ' + c, 'cost of staff and equipment used'], [fr.perDepPax.net.toFixed(2) + ' ' + c, 'net per departing passenger']]
      .map(([v, l]) => `<div style="border:1px solid rgba(127,127,127,.3);border-radius:10px;padding:8px 10px"><div style="font-size:11.5px;opacity:.7;font-weight:700">${escapeHtml(l)}</div><div style="font-size:19px;font-weight:800;font-variant-numeric:tabular-nums">${escapeHtml(v)}</div></div>`).join('')}</div>`
    + table(['', 'Item', 'Basis', `Amount (${c})`], rows, ['', 'Net for the day', '', m(fr.net)])
    + '<p class="note">Only the terminal processes this simulation covers: staff and equipment while open, charges for passengers who boarded, concessions on what passengers spent. Rent, energy, cleaning and apron costs come with the other modules.</p>';
  const csv = ['group,item,basis,amount', ...fr.lines.map(l => [l.group, l.item, l.basis, Math.round(l.amount)].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
  return { title: 'Cost and income', html, csv, order: 50 };
}

export const financeModule: SimModule = {
  id: 'finance', name: 'Cost and income', version: '0.1.0', status: 'preview', api: '^1.0', dataVersion: 1,
  summary: 'Staff, equipment, charges and concessions for the simulated day, per passenger and in total.',
  params: FINANCE_PARAMS,
  activate(ctx) {
    const data = () => ctx.data<FinanceData>(FINANCE_DEFAULTS);
    ctx.contribute('results.data', (r: Results) => computeFinance(r, data()));
    ctx.contribute('results.section', (r: Results) => section(computeFinance(r, data())));
    ctx.contribute('scenario.check', (_s: Scenario) => data().staffPerLane < 1 ? [{ level: 'warn', text: 'Cost and income: fewer than one screener per security lane.' }] : []);
  },
};

export default financeModule;
