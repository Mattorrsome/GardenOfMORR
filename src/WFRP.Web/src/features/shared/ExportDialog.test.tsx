import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog, type ExportFormat } from './ExportDialog';

const BESTIARY_FORMATS: ExportFormat[] = [
  { key: 'md', label: 'Text (Markdown)', ext: 'md' },
  { key: 'png', label: 'Image (PNG)', ext: 'png' },
];
const BESTIARY_OPTIONS = [
  { key: 'skills', label: 'Skills' },
  { key: 'talents', label: 'Talents' },
];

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

async function open() {
  const user = userEvent.setup();
  render(<ExportDialog name="Goblin" formats={BESTIARY_FORMATS} urlFor={(ext, o) => `/api/statblocks/goblin/export.${ext}?skills=${o.skills}&talents=${o.talents}`} options={BESTIARY_OPTIONS} />);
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
    await user.click(screen.getByRole('checkbox', { name: 'Skills' }));
    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:x'));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/statblocks/goblin/export.png?skills=true&talents=false');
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

    it('lists four choices and no description options', async () => {
      await openCharacter();
      expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Markdown', 'Plain text', 'PDF', 'Image (PNG)']);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(footer()).toEqual(['Cancel', 'Copy', 'Download']);
    });

    it('the format group is labelled Format', async () => {
      await openCharacter();
      expect(screen.getByRole('radiogroup', { name: 'Format' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Markdown' })).toBeChecked();
    });

    it('with PDF chosen, Copy stays in place, is disabled and fetches nothing', async () => {
      const user = await openCharacter();
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await user.click(screen.getByRole('radio', { name: 'PDF' }));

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
      await user.click(screen.getByRole('radio', { name: 'PDF' }));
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
      expect(fetchMock.mock.calls[0][0]).toBe('/api/characters/c1/export.txt');
    });

    it('a 503 shows the server message', async () => {
      const user = await openCharacter();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 'pdf_unavailable', message: 'PDF export is unavailable right now.', field: null }, { status: 503 })));
      await user.click(screen.getByRole('radio', { name: 'PDF' }));
      await user.click(screen.getByRole('button', { name: 'Download' }));
      expect(await screen.findByText('PDF export is unavailable right now.')).toBeInTheDocument();
    });

    it('is axe clean with the dialog open', async () => {
      await openCharacter();
      expect((await axe(screen.getByRole('dialog').parentElement!)).violations).toEqual([]);
    });
  });

  it('printHref adds an Open print view link that opens a new tab; without it there is none', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ExportDialog name="Grethe" formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl('c1')} printHref="/characters/c1/print" />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    const link = within(screen.getByRole('dialog')).getByRole('link', { name: /Open print view/ });
    expect(link).toHaveAttribute('href', '/characters/c1/print');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveClass('underline', 'text-terracotta');
    expect(link).toHaveAccessibleName('Open print view (opens in a new tab)');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    unmount();

    render(<ExportDialog name="Grethe" formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl('c1')} />);
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.queryByRole('link', { name: /Open print view/ })).not.toBeInTheDocument();
  });
});
