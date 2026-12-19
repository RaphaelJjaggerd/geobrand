import { expect, it } from 'vitest'

import { cacheRules, edgeSecretRules, setRecord } from './cloudflare'

it('caches only the hashed assets and the map, and nothing else', () => {
  const [cached, rest] = cacheRules()
  expect(cached!.expression).toBe(
    'starts_with(http.request.uri.path, "/assets/") or starts_with(http.request.uri.path, "/map/")',
  )
  expect(cached!.action_parameters).toMatchObject({ cache: true })
  expect(rest!.expression).toBe(`not (${cached!.expression})`)
  expect(rest!.action_parameters).toEqual({ cache: false })
})

it('makes a missing record, corrects a wrong one and leaves a right one', async () => {
  const calls: string[] = []
  const api = (existing: unknown[]) => async (method: string, path: string) => {
    calls.push(`${method} ${path.split('?')[0]}`)
    return { result: method === 'GET' ? existing : {} }
  }
  const same = { id: 'r1', type: 'A', name: 'x.gg', content: '1.1.1.1', proxied: true }

  await setRecord(api([]), 'x.gg', '1.1.1.1')
  await setRecord(api([{ ...same, content: '2.2.2.2' }]), 'x.gg', '1.1.1.1')
  await setRecord(api([same]), 'x.gg', '1.1.1.1')

  expect(calls).toEqual([
    'GET /dns_records',
    'POST /dns_records',
    'GET /dns_records',
    'PUT /dns_records/r1',
    'GET /dns_records',
  ])
})

it("sets the edge secret header on every request, replacing the client's", () => {
  const [rule] = edgeSecretRules('s3cret')
  expect(rule!.expression).toBe('true')
  expect(rule!.action_parameters.headers['x-edge-secret']).toEqual({
    operation: 'set',
    value: 's3cret',
  })
})
