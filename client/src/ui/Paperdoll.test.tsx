import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Appearance, SchoolKey } from '@shared/data';
import { Paperdoll } from './Paperdoll';
import fixtures from './paperdoll.fixtures.json';

// Die Fixtures wurden mit der Paperdoll vor dem Umbau auf ui/palette.ts erzeugt (Commit c06ab67).
// Die Editor-Vorschau muss byte-gleich bleiben.
describe('Paperdoll', () => {
  it.each(fixtures as { appearance: Appearance; school: SchoolKey; animated: boolean; html: string }[])(
    'bleibt byte-gleich ($appearance.hair, $appearance.outfit, $school)',
    ({ appearance, school, animated, html }) => {
      expect(renderToStaticMarkup(<Paperdoll appearance={appearance} school={school} animated={animated} />)).toBe(html);
    },
  );
});
