import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ExportDialog } from './ExportDialog';

beforeAll(() => {
  // jsdom may lack the modal API.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  const user = userEvent.setup();
  render(<ExportDialog slug="goblin" name="Goblin" />);
  await user.click(screen.getByRole('button', { name: 'Export' }));
  return user;
}

describe('ExportDialog', () => {
  it('opens with Text checked and description boxes unticked', async () => {
    await open();
    expect(screen.getByRole('dialog', { name: 'Export Goblin' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Text (Markdown)' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Skills' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Talents' })).not.toBeChecked();
    expect(screen.getByText('Special rules and weapon Special text are always included.')).toBeInTheDocument();
  });

  it('Download href reflects choices', async () => {
    const user = await open();
    await user.click(screen.getByRole('radio', { name: 'Image (PNG)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Skills' }));
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      '/api/statblocks/goblin/export.png?skills=true&talents=false',
    );
  });

  it('Copy text writes the fetched body to the clipboard', async () => {
    const user = await open();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => '# Goblin' });
    vi.stubGlobal('fetch', fetchMock);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('# Goblin'));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/statblocks/goblin/export.md?skills=false&talents=false');
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
  });

  it('copy image falls back with message when ClipboardItem missing', async () => {
    const user = await open();
    vi.stubGlobal('ClipboardItem', undefined);
    vi.stubGlobal('fetch', vi.fn());
    await user.click(screen.getByRole('radio', { name: 'Image (PNG)' }));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText("Copying images isn't supported in this browser — use Download.")).toBeInTheDocument();
  });

  it('shows the envelope message on 429', async () => {
    const user = await open();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn() } });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ code: 'rate_limited', message: 'Too many exports.', field: null }),
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Too many exports.')).toBeInTheDocument();
  });

  it('Cancel closes and focus returns to the trigger', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
  });

  it('is axe clean with the dialog open', async () => {
    await open();
    const dialog = screen.getByRole('dialog');
    expect((await axe(dialog.parentElement!)).violations).toEqual([]);
  });
});
