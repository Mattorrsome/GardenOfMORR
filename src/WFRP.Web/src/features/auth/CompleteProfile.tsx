import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { apiPost } from '../../lib/api-client';
import { usePageHeading } from '../../lib/usePageHeading';
import { ME_QUERY_KEY } from '../shared/SiteHeader';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

/** First sign-in lands here (the API redirects an allowlisted, profile-less login to this path):
 * pick a display name, which turns the provisional cookie into a real session. */
export function CompleteProfile() {
  const headingRef = usePageHeading<HTMLHeadingElement>('Complete your profile');
  const [displayName, setDisplayName] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const submit = useMutation({
    mutationFn: () =>
      apiPost('/api/auth/complete-profile', { displayName }, z.object({ id: z.string(), displayName: z.string() })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      navigate('/');
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit.mutate();
  };

  return (
    <section className="mx-auto max-w-md">
      <h1 ref={headingRef} tabIndex={-1}>
        Complete your profile
      </h1>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <label className="flex flex-col">
          Display name
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        </label>
        <Tooltip text="Save your display name and go on to the site" className="relative inline-block self-start">
          <button type="submit" disabled={submit.isPending} className="min-h-11 border border-woodcut px-4">
            Continue
          </button>
        </Tooltip>
        <InlineError error={submit.error} action="save your profile" />
      </form>
    </section>
  );
}
