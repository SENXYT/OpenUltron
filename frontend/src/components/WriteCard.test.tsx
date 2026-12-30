import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { WriteCard } from './WriteCard';

it('shows the text with its lines, and both buttons', () => {
  const page = renderToStaticMarkup(<WriteCard text={'Einkaufsliste\n- Milch <2 l>'} onClose={() => undefined} />);
  expect(page).toContain('Einkaufsliste\n- Milch &lt;2 l&gt;');
  expect(page).toContain('white-space:pre-wrap');
  expect(page).toMatch(/Kopieren<\/button>.*Schließen<\/button>/s);
  expect(page).toMatch(/role="status" hidden=""/);
});
