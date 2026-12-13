// The PaxTwin logo, inline so it follows the theme: a corridor (the line) with a queue of passengers (the dots) on a
// sign plate. Light grounds: dark plate, yellow route. Dark grounds: yellow plate, dark route (see the design system).
// Stand-in drawn from the design system's description until the logo files are added to the app (R1 prep).
export const LOGO_MARK = `<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><rect class="lp" x="1" y="1" width="30" height="30" rx="5"/>`
  + `<path class="lr" d="M6 23h9a7 7 0 0 0 7-7V6" fill="none" stroke-width="2.6" stroke-linecap="round"/>`
  + `<circle class="ld" cx="9" cy="17.5" r="1.7"/><circle class="ld" cx="13.5" cy="17.5" r="1.7"/><circle class="ld" cx="16.5" cy="12" r="1.7"/></svg>`;
export const LOGO = `${LOGO_MARK}<span class="brand">PaxTwin</span>`;
