import { Tooltip } from '../shared/Tooltip';

/** A GM-entered slot in the initiative order (an event, a trap, reinforcements). The server places it. */
export function ManualEntryForm({ onAdd }: { onAdd: (label: string, initiative: number) => Promise<boolean> }) {
  return (
    <form
      aria-label="Add a manual entry"
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const label = String(data.get('label')).trim();
        const raw = String(data.get('initiative') ?? '').trim();
        const initiative = Number(raw);
        // A blank box is missing, never Number('') = 0.
        if (!label || raw === '' || !Number.isInteger(initiative) || initiative < 0) return;
        void onAdd(label, initiative).then((added) => added && form.reset());
      }}
    >
      <label className="inline-flex items-center gap-1">
        <span>Entry name</span>
        <input name="label" required className="control-h w-40 border border-ink bg-parchment-light px-1" />
      </label>
      <label className="inline-flex items-center gap-1">
        <span>Entry initiative</span>
        <input name="initiative" type="number" min={0} max={999} step={1} required className="control-h w-20 border border-ink bg-parchment-light px-1" />
      </label>
      <Tooltip text="Put this entry into the initiative order">
        <button type="submit" className="btn">
          Add entry
        </button>
      </Tooltip>
    </form>
  );
}
