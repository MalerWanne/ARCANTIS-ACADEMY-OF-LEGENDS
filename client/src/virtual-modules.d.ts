/** Öffentliche Teilmenge von content/discoveries.json (ohne `text`), erzeugt von client/build/publicContent.ts. */
declare module 'virtual:arcantis/discoveries' {
  const discoveries: readonly { key: string; map: string; x: number; y: number; range: number; kind: string; title: string }[];
  export default discoveries;
}

/** Spielversion aus package.json (vite.config.ts → define). */
declare const __ARCANTIS_BUILD__: string;
