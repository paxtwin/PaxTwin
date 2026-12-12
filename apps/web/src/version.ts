// Product name, build number and release name. The build fills in the build number and the release name from
// package.json ("version" and "release"), so a new build or release is changed in one place.
declare const __APP_VERSION__: string;
declare const __APP_RELEASE__: string;

export const PRODUCT = 'PaxTwin';
/** Build number, e.g. 5.9.0. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
/** Release name, e.g. R1; empty until the first release. */
export const APP_RELEASE: string = typeof __APP_RELEASE__ === 'string' ? __APP_RELEASE__ : '';
/** "R1 (build 5.9.0)" once released, "build 5.9.0" before. */
export const versionLabel = (v = APP_VERSION, rel = APP_RELEASE) => rel ? `${rel} (build ${v})` : `build ${v}`;
/** Short form for the top bar: "R1" or "v5.9.0". */
export const shortVersion = (v = APP_VERSION, rel = APP_RELEASE) => rel || 'v' + v;
