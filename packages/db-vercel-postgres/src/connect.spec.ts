import { VercelPool } from '@vercel/postgres'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { VercelPostgresAdapter } from './types.js'

import { connect } from './connect.js'

const connectionString = 'postgres://user:password@db-pooler.example.com/payload'

describe('db-vercel-postgres connect', () => {
  const clientStatements: string[] = []
  const poolStatements: string[] = []
  const release = vi.fn()

  beforeEach(() => {
    vi.stubEnv('POSTGRES_URL', connectionString)

    // No database: record which connection each statement is sent through
    vi.spyOn(VercelPool.prototype, 'connect').mockImplementation(() =>
      Promise.resolve({
        query: ({ text }: { text: string }) => {
          clientStatements.push(text)
          return Promise.resolve({ rows: [] })
        },
        release,
      }),
    )
    vi.spyOn(VercelPool.prototype, 'query').mockImplementation((...args: unknown[]) => {
      poolStatements.push((args[0] as { text: string }).text)
      return Promise.resolve({ rows: [] })
    })
  })

  afterEach(() => {
    clientStatements.length = 0
    poolStatements.length = 0
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each([
    { name: 'the default pool', poolOptions: undefined },
    { name: 'a pool built from options', poolOptions: { connectionString } },
  ])('should run a transaction on a single connection with $name', async ({ poolOptions }) => {
    // Production builds minify class names
    Object.defineProperty(VercelPool, 'name', { value: 'tI' })

    const adapter = {
      createExtensions: () => Promise.resolve(),
      operatorHandlers: [],
      payload: { logger: { error: vi.fn(), info: vi.fn() } },
      poolOptions,
      push: false,
      schema: {},
    } as unknown as VercelPostgresAdapter // only what `connect` reads

    await connect.call(adapter)
    await adapter.drizzle.transaction(async (tx) => {
      await tx.execute(sql`select 1`)
    })

    expect(poolStatements).toStrictEqual([])
    expect(clientStatements).toStrictEqual(['begin', 'select 1', 'commit'])
    expect(release).toHaveBeenCalledOnce()
  })
})
