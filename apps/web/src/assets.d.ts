// Files the build inlines (tools/build.mjs: .svg as text, .woff2 and .woff as data URLs).
declare module '*.svg' { const text: string; export default text; }
declare module '*.woff2' { const dataUrl: string; export default dataUrl; }
declare module '*.woff' { const dataUrl: string; export default dataUrl; }
