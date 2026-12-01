import { useId, useState } from 'react';
import { PickPills } from '../shared/pickers';

export type PickOption = { slug: string; spec: string | null; label: string; needsSpec: boolean };
export type PickGroup = { key: string; needed: number; options: PickOption[] };
export type Picks = Record<string, { slug: string; spec: string | null }[]>;

const optionKey = (o: PickOption) => `${o.slug}|${o.spec ?? ''}`;

/** One fieldset per group: pills (pick one), checkboxes (pick `needed`), and a text box for an "any"
 * option, whose text is the pick's spec. Nothing is preselected (AD-16); the server judges the picks. */
export function PickGroups({ groups, value, onChange }: { groups: PickGroup[]; value: Picks; onChange: (next: Picks) => void }) {
  const base = useId();
  const [texts, setTexts] = useState<Record<string, string>>({});

  const pickOf = (groupKey: string, o: PickOption) => ({ slug: o.slug, spec: o.needsSpec ? (texts[`${groupKey}|${optionKey(o)}`] ?? '') : o.spec });
  const isPicked = (groupKey: string, o: PickOption) => (value[groupKey] ?? []).some((p) => p.slug === o.slug && (o.needsSpec || p.spec === o.spec));

  const setGroup = (groupKey: string, picks: { slug: string; spec: string | null }[]) => {
    const next = { ...value, [groupKey]: picks };
    if (picks.length === 0) delete next[groupKey];
    onChange(next);
  };

  const type = (g: PickGroup, o: PickOption, text: string) => {
    setTexts({ ...texts, [`${g.key}|${optionKey(o)}`]: text });
    // Typing never switches the pick: an unpicked option keeps the text for when it is picked.
    if (!isPicked(g.key, o)) return;
    const others = (value[g.key] ?? []).filter((p) => p.slug !== o.slug);
    setGroup(g.key, g.needed > 1 ? [...others, { slug: o.slug, spec: text }] : [{ slug: o.slug, spec: text }]);
  };

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const legend = g.options.map((o) => o.label).join(' or ');
        return (
          <fieldset key={g.key} className="border border-woodcut px-3 py-2">
            <legend className="px-1 font-semibold">{legend}</legend>
            {g.needed > 1 ? (
              <p className="mb-1 text-[length:var(--fs-small)]">Pick {g.needed}.</p>
            ) : null}
            {g.needed > 1 ? (
              g.options.map((o) => (
                <label key={optionKey(o)} className="block leading-8">
                  <input
                    type="checkbox"
                    checked={isPicked(g.key, o)}
                    onChange={(e) => {
                      const others = (value[g.key] ?? []).filter((p) => !(p.slug === o.slug && (o.needsSpec || p.spec === o.spec)));
                      setGroup(g.key, e.target.checked ? [...others, pickOf(g.key, o)] : others);
                    }}
                  />{' '}
                  {o.label}
                </label>
              ))
            ) : (
              <PickPills
                label={legend}
                value={g.options.find((o) => isPicked(g.key, o)) ? optionKey(g.options.find((o) => isPicked(g.key, o))!) : null}
                options={g.options.map((o) => ({ value: optionKey(o), label: o.label }))}
                onPick={(picked) => {
                  const o = g.options.find((x) => optionKey(x) === picked)!;
                  setGroup(g.key, [pickOf(g.key, o)]);
                }}
              />
            )}
            {g.options.filter((o) => o.needsSpec).map((o) => {
              const id = `${base}-${g.key}-${optionKey(o)}`;
              return (
                <div key={id} className="mt-2">
                  <label htmlFor={id} className="mr-2">
                    {o.label} specialisation
                  </label>
                  <input id={id} type="text" className="control-h" value={texts[`${g.key}|${optionKey(o)}`] ?? ''} onChange={(e) => type(g, o, e.target.value)} />
                </div>
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
}
