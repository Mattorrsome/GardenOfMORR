import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';

const booksSchema = rulesListSchema(z.object({ code: z.string(), title: z.string() }));

/** A book's name (from /api/books). Falls back to the bare code while the list loads, on error, or for an unknown code. */
export function BookCode({ code }: { code: string }) {
  const { data } = useQuery({ queryKey: ['books'], queryFn: () => apiGet('/api/books', booksSchema) });
  return <>{data?.items.find((b) => b.code === code)?.title ?? code}</>;
}
