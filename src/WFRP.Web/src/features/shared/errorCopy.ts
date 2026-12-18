import { ApiError } from '../../lib/api-client';

export type ErrorKind = 'general' | 'not-found' | 'not-authorized' | 'sign-in-failed';

export const ERROR_COPY: Record<ErrorKind, { title: string; text: string; image: string | null }> = {
  general: { title: 'Something went wrong', text: 'Something went wrong loading this page.', image: null },
  'not-found': { title: 'Not found', text: "There's nothing at this address.", image: null },
  'not-authorized': {
    title: "You can't sign in",
    text: "This account isn't on the list for The Garden of MORR. Ask the site owner to add you.",
    image: null,
  },
  'sign-in-failed': {
    title: "Sign-in didn't finish",
    text: "Google or Discord didn't complete the sign-in. Try again.",
    image: null,
  },
};

// ApiError's own `code` (the server's ErrorEnvelope.Code) is the more useful name for a failed
// request; other errors fall back to their class name.
export const errorCode = (error: unknown): string =>
  error instanceof ApiError ? error.code : error instanceof Error ? error.name : 'Error';

export const isNotFound = (error: unknown): boolean => error instanceof ApiError && error.status === 404;
