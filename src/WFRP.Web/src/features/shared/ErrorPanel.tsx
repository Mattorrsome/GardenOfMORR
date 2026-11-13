import { Link } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { ERROR_COPY, type ErrorKind } from './errorCopy';
import { SignInLinks } from './SignInLinks';
import { Tooltip } from './Tooltip';

const btn = 'inline-flex min-h-11 items-center border border-woodcut px-3 no-underline';

// Separate component so usePageHeading (title + focus) only runs when the panel is the page body.
function PageHeading({ title }: { title: string }) {
  const ref = usePageHeading<HTMLHeadingElement>(title);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {title}
    </h1>
  );
}

/** headingLevel 1 when this replaces the whole page body; 2 when the page's own h1 still renders. */
export function ErrorPanel({
  kind,
  text,
  code,
  onRetry,
  headingLevel = 1,
}: {
  kind: ErrorKind;
  text?: string;
  code?: string;
  onRetry?: () => void;
  headingLevel?: 1 | 2;
}) {
  const copy = ERROR_COPY[kind];
  return (
    <section role="alert" className="mx-auto flex max-w-xl flex-col items-center gap-2 p-3 text-center print:hidden">
      {copy.image ? (
        <img src={copy.image} alt="" />
      ) : (
        <div aria-hidden="true" className="h-[90px] w-[120px] border-2 border-dashed border-woodcut" />
      )}
      {headingLevel === 1 ? <PageHeading title={copy.title} /> : <h2>{copy.title}</h2>}
      <p>{text ?? copy.text}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {onRetry && (
          <Tooltip text="Run the failed request again">
            <button type="button" onClick={onRetry} className={`${btn} bg-blood text-parchment-light`}>
              Try again
            </button>
          </Tooltip>
        )}
        {kind === 'sign-in-failed' && <SignInLinks className={`${btn} bg-blood text-parchment-light`} />}
        <Link to="/" className={`${btn} bg-parchment-mid text-ink`}>
          Back to home
        </Link>
      </div>
      {code && <p className="text-[length:var(--fs-small)]">Error code: {code}</p>}
    </section>
  );
}
