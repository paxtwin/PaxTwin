// The PaxTwin logo from the design system's files (apps/web/assets/brand, copied from the PaxTwin design system):
// a corridor (the line) with a queue of passengers (the dots) on a sign plate. On light grounds the dark plate with the
// yellow route; on dark grounds the yellow plate (the CSS shows the one that fits the theme). Do not redraw or recolour it.
import MARK_LIGHT from '../assets/brand/paxtwin-mark.svg';
import MARK_DARK from '../assets/brand/paxtwin-mark-yellow.svg';
import LOGO_LIGHT from '../assets/brand/paxtwin-logo.svg';
import LOGO_DARK from '../assets/brand/paxtwin-logo-on-dark.svg';

const tag = (svg: string, cls: string) => svg.replace('<svg ', `<svg class="${cls}" aria-hidden="true" focusable="false" `).replace(/<title>[^<]*<\/title>/, '');
/** The mark alone, for the top bar (the product name is in the window title and the tooltip). */
export const LOGO_MARK = tag(MARK_LIGHT, 'logo-mark on-light') + tag(MARK_DARK, 'logo-mark on-dark');
/** Mark and name, for the start screen. */
export const LOGO = tag(LOGO_LIGHT, 'logo-full on-light') + tag(LOGO_DARK, 'logo-full on-dark') + '<span class="sr">PaxTwin</span>';
/** The light-ground logo as a file, for reports (always printed on white). */
export const LOGO_FILE = LOGO_LIGHT;
export const MARK_FILE = MARK_LIGHT;
