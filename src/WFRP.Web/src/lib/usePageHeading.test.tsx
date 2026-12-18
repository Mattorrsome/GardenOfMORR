import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/renderWithProviders';
import { usePageHeading } from './usePageHeading';

function NamedPage() {
  const [name, setName] = useState('');
  const ref = usePageHeading<HTMLHeadingElement>(name || 'New');
  return (
    <>
      <h1 ref={ref} tabIndex={-1}>{name || 'New'}</h1>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
    </>
  );
}

/** A heading that only renders once its data is in (the NPC builder after a template is picked). */
function LateHeadingPage() {
  const [name, setName] = useState('');
  const [loaded, setLoaded] = useState(false);
  const ref = usePageHeading<HTMLHeadingElement>(name || 'New');
  return (
    <>
      {loaded ? <h1 ref={ref} tabIndex={-1}>{name || 'New'}</h1> : <button type="button" onClick={() => setLoaded(true)}>Load</button>}
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
    </>
  );
}

describe('usePageHeading', () => {
  it('focuses a heading that mounts late once, and never takes focus back from typing (2026-11-18)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LateHeadingPage />);

    await user.click(screen.getByRole('button', { name: 'Load' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

    const box = screen.getByRole('textbox', { name: 'Name' });
    await user.click(box);
    await user.type(box, 'Gunther');

    expect(box).toHaveFocus();
    expect(box).toHaveValue('Gunther');
  });

  it('focuses the heading on arrival', () => {
    renderWithProviders(<NamedPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('keeps the title live without stealing focus from an input that drives it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<NamedPage />);

    const box = screen.getByRole('textbox', { name: 'Name' });
    await user.click(box);
    await user.type(box, 'Gunther');

    expect(box).toHaveFocus();
    expect(box).toHaveValue('Gunther');
    expect(document.title).toBe('Gunther · The Garden of MORR');
  });
});
