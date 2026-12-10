import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog, NPC_EXPORT_FORMATS } from './ExportDialog';

const goblinUrl = (ext: string, o: Record<string, boolean>) => `/api/statblocks/goblin/export.${ext}?talents=${o.talents}&qualities=${o.qualities}&spells=${o.spells}`;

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
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** ClipboardItem + clipboard.write that, like a browser, waits on each item's data and rejects with
 * a generic NotAllowedError when that data rejects. */
function clipboardItemStub(reject?: unknown) {
  const items: Record<string, Promise<Blob>>[] = [];
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(data: Record<string, Promise<Blob>>) {
        items.push(data);
      }
    },
  );
  const write = vi.fn(async () => {
    try {
      await Promise.all(items.flatMap((i) => Object.values(i)));
    } catch {
      throw new DOMException('Data could not be read', 'NotAllowedError');
    }
    if (reject) throw reject;
  });
  vi.stubGlobal('navigator', { clipboard: { write } });
  return { write, items };
}

async function openRaw() {
  const user = userEvent.setup();
  render(<ExportDialog name="Goblin" formats={NPC_EXPORT_FORMATS} urlFor={goblinUrl} />);
  await user.click(screen.getByRole('button', { name: 'Export' }));
  return user;
}

/** Opens with Markdown picked: most tests exercise the text paths (the default format is the image). */
async function open() {
  const user = await openRaw();
  await user.click(screen.getByRole('radio', { name: 'Markdown' }));
  return user;
}

describe('ExportDialog', () => {
  it('opens with Image checked and description boxes unticked', async () => {
    await openRaw();
    expect(screen.getByRole('dialog', { name: 'Export Goblin' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Image (PNG)' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Talents' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Weapon qualities' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Spells' })).not.toBeChecked();
  });

  it('legend reads "Include descriptions" with Talents, Weapon qualities, Spells checkboxes', async () => {
    await openRaw();
    expect(screen.getByRole('group', { name: 'Include descriptions' })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').map((c) => c.parentElement?.textContent?.trim())).toEqual(['Talents', 'Weapon qualities', 'Spells']);
  });

  it('has no "Special rules ... always included" note and no print view link', async () => {
    await openRaw();
    expect(screen.queryByText(/always included/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /print view/i })).not.toBeInTheDocument();
  });

  it('NPC formats offer no PDF', async () => {
    await openRaw();
    expect(screen.getAllByRole('radio').map((r) => r.parentElement?.textContent?.trim())).toEqual(['Image (PNG)', 'Markdown', 'Plain text']);
  });

  it('Spells checkbox only when hasSpells is true', async () => {
    const user = userEvent.setup();
    render(<ExportDialog name="Goblin" formats={NPC_EXPORT_FORMATS} urlFor={goblinUrl} hasSpells={false} />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.queryByRole('checkbox', { name: 'Spells' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Talents' })).toBeInTheDocument();
  });

  it('urlFor never receives spells=true when hasSpells is false', async () => {
    localStorage.setItem('export-descriptions', JSON.stringify({ spells: true }));
    const urlFor = vi.fn().mockReturnValue('/x');
    const user = userEvent.setup();
    render(<ExportDialog name="Goblin" formats={NPC_EXPORT_FORMATS} urlFor={urlFor} hasSpells={false} />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(urlFor).toHaveBeenLastCalledWith('png', { talents: false, qualities: false, spells: false });
  });

  it('hides the descriptions fieldset while PDF is selected', async () => {
    const user = userEvent.setup();
    render(<ExportDialog name="Hans" formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl('c1')} />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('group', { name: 'Include descriptions' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'PDF (character sheet)' }));
    expect(screen.queryByRole('group', { name: 'Include descriptions' })).not.toBeInTheDocument();
  });

  it('remembers ticks across dialog instances (localStorage)', async () => {
    const user = await openRaw();
    await user.click(screen.getByRole('checkbox', { name: 'Weapon qualities' }));
    cleanup();
    await openRaw();
    expect(screen.getByRole('checkbox', { name: 'Weapon qualities' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Talents' })).not.toBeChecked();
  });

  it('still works when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const user = await openRaw();
    await user.click(screen.getByRole('checkbox', { name: 'Talents' }));
    expect(screen.getByRole('checkbox', { name: 'Talents' })).toBeChecked();
  });

  it('urlFor receives { talents, qualities, spells }', async () => {
    const urlFor = vi.fn().mockReturnValue('/x');
    const user = userEvent.setup();
    render(<ExportDialog name="Goblin" formats={NPC_EXPORT_FORMATS} urlFor={urlFor} />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('checkbox', { name: 'Spells' }));
    expect(urlFor).toHaveBeenLastCalledWith('png', { talents: false, qualities: false, spells: true });
  });

  it('Download fetches the chosen URL, then creates and revokes an object URL', async () => {
    const user = await open();
    const fetchMock = vi.fn().mockResolvedValue(new Response('x'));
    vi.stubGlobal('fetch', fetchMock);
    const create = vi.fn().mockReturnValue('blob:x');
    const revoke = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await user.click(screen.getByRole('radio', { name: 'Image (PNG)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Talents' }));
    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:x'));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/statblocks/goblin/export.png?talents=true&qualities=false&spells=false');
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    click.mockRestore();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  it('Download shows the envelope message on 429', async () => {
    const user = await open();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ code: 'rate_limited', message: 'Too many exports.', field: null }),
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Download' }));
    expect(await screen.findByText('Too many exports.')).toBeInTheDocument();
  });

  it('copy text without navigator.clipboard shows a message', async () => {
    const user = await open();
    vi.stubGlobal('navigator', {});
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copying is not supported in this browser — use Download.')).toBeInTheDocument();
  });

  it('Copy text falls back to writeText without ClipboardItem', async () => {
    const user = await open();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => '# Goblin' });
    vi.stubGlobal('fetch', fetchMock);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('# Goblin'));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/statblocks/goblin/export.md?talents=false&qualities=false&spells=false');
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

  it('Download revokes the object URL after the click, not synchronously', async () => {
    const user = await open();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x')));
    const revoke = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = revoke;
    let revokedBeforeNextMicrotask: number | null = null;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      queueMicrotask(() => (revokedBeforeNextMicrotask = revoke.mock.calls.length));
    });
    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:x'));
    expect(revokedBeforeNextMicrotask).toBe(0);
    click.mockRestore();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  it("Download names the file from the server's Content-Disposition", async () => {
    const user = await open();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('x', { headers: { 'Content-Disposition': "attachment; filename=goblin-warband.md; filename*=UTF-8''goblin-warband.md" } }),
      ),
    );
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(name).toBe('goblin-warband.md'));
    click.mockRestore();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  it('Copy text starts clipboard.write inside the click with a pending text/plain item (WebKit)', async () => {
    const user = await open();
    const { write, items } = clipboardItemStub();
    let respond!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((r) => (respond = r))));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(write).toHaveBeenCalledTimes(1); // before the fetch has answered
    respond(new Response('# Goblin'));
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    const blob = await items[0]['text/plain'];
    expect(blob.type).toBe('text/plain');
    expect(await blob.text()).toBe('# Goblin');
  });

  it('Copy image writes an image/png ClipboardItem', async () => {
    const user = await open();
    const { items } = clipboardItemStub();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Blob(['png']))));
    await user.click(screen.getByRole('radio', { name: 'Image (PNG)' }));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    expect((await items[0]['image/png']).type).toBe('image/png');
  });

  it('Copy via ClipboardItem still shows the envelope message on 429', async () => {
    const user = await open();
    clipboardItemStub();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 'rate_limited', message: 'Too many exports.', field: null }, { status: 429 })));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Too many exports.')).toBeInTheDocument();
  });

  it('a clipboard permission rejection says copying was blocked', async () => {
    const user = await open();
    clipboardItemStub(new DOMException('denied', 'NotAllowedError'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('# Goblin')));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copying was blocked by the browser — use Download.')).toBeInTheDocument();
  });

  it('while a request is in flight it shows Preparing… and a second click fires no second fetch', async () => {
    const user = await open();
    let respond!: (r: Response) => void;
    const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((r) => (respond = r)));
    vi.stubGlobal('fetch', fetchMock);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const download = screen.getByRole('button', { name: 'Download' });
    await user.click(download);
    expect(screen.getByRole('status')).toHaveTextContent('Preparing…');
    expect(download).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Copy' })).toHaveAttribute('aria-disabled', 'true');
    await user.click(download);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    respond(new Response('x'));
    await waitFor(() => expect(download).toHaveAttribute('aria-disabled', 'false'));
    expect(screen.getByRole('status')).not.toHaveTextContent('Preparing…');
    click.mockRestore();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  it('Cancel closes and focus returns to the trigger', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
  });

  // Live check 2026-11-16: mounted in a saved-list Actions cell (`text-right whitespace-nowrap`),
  // the dialog's heading and Format label rendered right-aligned. jsdom has no cascade, so the reset
  // classes stand in for the layout.
  // Final review 2026-11-17: an error message or the clipboard fallback wraps to two lines at 22rem;
  // the status line reserves both so a message never grows the dialog.
  it('the status line reserves two lines', async () => {
    await open();
    expect(screen.getByRole('status')).toHaveClass('min-h-12');
  });

  it('does not inherit alignment or no-wrap from where it is mounted', async () => {
    await open();
    expect(screen.getByRole('dialog')).toHaveClass('text-left', 'whitespace-normal');
  });

  it('is axe clean with the dialog open', async () => {
    await open();
    const dialog = screen.getByRole('dialog');
    expect((await axe(dialog.parentElement!)).violations).toEqual([]);
  });

  describe('character formats', () => {
    async function openCharacter() {
      const user = userEvent.setup();
      render(<ExportDialog name="Hans" formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl('c1')} />);
      await user.click(screen.getByRole('button', { name: 'Export' }));
      return user;
    }

    const footer = () => within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent);

    it('lists four choices, PDF last', async () => {
      await openCharacter();
      expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Image (PNG)', 'Markdown', 'Plain text', 'PDF (character sheet)']);
      expect(footer()).toEqual(['Cancel', 'Copy', 'Download']);
    });

    it('the format group is labelled Format', async () => {
      await openCharacter();
      expect(screen.getByRole('radiogroup', { name: 'Format' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Image (PNG)' })).toBeChecked();
    });

    it('with PDF chosen, Copy stays in place, is disabled and fetches nothing', async () => {
      const user = await openCharacter();
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await user.click(screen.getByRole('radio', { name: 'PDF (character sheet)' }));

      // Nothing appears or disappears when the format changes: the footer never shifts.
      expect(footer()).toEqual(['Cancel', 'Copy', 'Download']);
      const copy = screen.getByRole('button', { name: 'Copy' });
      expect(copy).toHaveAttribute('aria-disabled', 'true');
      await user.click(copy);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();

      // Back on a copyable format it is live again.
      await user.click(screen.getByRole('radio', { name: 'Markdown' }));
      expect(copy).toHaveAttribute('aria-disabled', 'false');
    });

    it('the PDF Copy tooltip says why', async () => {
      const user = await openCharacter();
      await user.click(screen.getByRole('radio', { name: 'PDF (character sheet)' }));
      await user.hover(screen.getByRole('button', { name: 'Copy' }));
      expect(screen.getByRole('tooltip')).toHaveTextContent('PDF can only be downloaded');
    });

    it('trigger="icon" is an icon button named after the entry', async () => {
      const user = userEvent.setup();
      render(<ExportDialog name="Blip" formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl('c1')} trigger="icon" />);
      const trigger = screen.getByRole('button', { name: 'Export Blip' });
      expect(trigger).toHaveClass('icon-button');
      await user.click(trigger);
      expect(screen.getByRole('dialog', { name: 'Export Blip' })).toBeInTheDocument();
    });

    it('Plain text copies via writeText from the .txt URL', async () => {
      const user = await openCharacter();
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => 'Hans' });
      vi.stubGlobal('fetch', fetchMock);
      await user.click(screen.getByRole('radio', { name: 'Plain text' }));
      await user.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('Hans'));
      expect(fetchMock.mock.calls[0][0]).toBe('/api/characters/c1/export.txt?talents=false&qualities=false&spells=false');
    });

    it('a PDF refusal shows the server message', async () => {
      const user = await openCharacter();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 'pdf_pc_only', message: 'PDF export is for player characters only.', field: null }, { status: 400 })));
      await user.click(screen.getByRole('radio', { name: 'PDF (character sheet)' }));
      await user.click(screen.getByRole('button', { name: 'Download' }));
      expect(await screen.findByText('PDF export is for player characters only.')).toBeInTheDocument();
    });

    it('is axe clean with the dialog open', async () => {
      await openCharacter();
      expect((await axe(screen.getByRole('dialog').parentElement!)).violations).toEqual([]);
    });
  });

});
