import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';

const booksSchema = rulesListSchema(z.object({ code: z.string(), title: z.string() }));

/** A book's short code, naming the book on hover. Falls back to the bare code until the list loads. */
export function BookCode({ code }: { code: string }) {
  const { data } = useQuery({ queryKey: ['books'], queryFn: () => apiGet('/api/books', booksSchema) });
  const title = data?.items.find((b) => b.code === code)?.title;
  return title ? <abbr title={title}>{code}</abbr> : <>{code}</>;
}
