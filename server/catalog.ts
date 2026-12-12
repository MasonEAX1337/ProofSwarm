import { z } from 'zod'

const item = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.string(),
  fields: z.array(z.string()),
  source: z.string(),
  solved: z.boolean().optional(),
  lean: z.string().nullish(),
  statement: z.string().nullish(),
  module: z.string().nullish(),
  decl: z.string().nullish(),
  upstreamCommit: z.string().optional(),
})
export async function catalog(query: string, detail = false) {
  const path = detail
    ? '/' + encodeURIComponent(query)
    : '?' +
      new URLSearchParams({
        q: query,
        limit: '20',
        kind: 'open',
        sort: query ? 'relevance' : 'famous',
      })
  const response = await fetch('https://lefttosolve.com/api/problems' + path, {
    signal: AbortSignal.timeout(12000),
    redirect: 'error',
  })
  if (!response.ok) throw Error('Catalogue returned HTTP ' + response.status)
  const data = await response.json()
  return detail
    ? item.parse(data)
    : z.object({ total: z.number(), items: z.array(item) }).parse(data)
}
