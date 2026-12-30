/**
 * Send the same requests to the TypeScript server and the Blood server and
 * report where their answers differ. Each gets its own copy of the database.
 *
 *   blood build --release server.main -o wordle-server   (in server/)
 *   bun server/parity/compare.ts server/wordle-server [games]
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LIKELY_WORDS, evaluate } from '../../shared/src'

const root = resolve(import.meta.dir, '../..')
const binary = resolve(process.argv[2] ?? join(root, 'server/wordle-server'))
const games = Number(process.argv[3] ?? 150)

const work = mkdtempSync(join(tmpdir(), 'wordle-parity-'))
copyFileSync(join(root, 'wordle.sqlite3'), join(work, 'wordle.sqlite3'))
copyFileSync(join(root, 'wordle.sqlite3'), join(work, 'blood.sqlite3'))

const servers = [
  Bun.spawn(['bun', join(root, 'bin/www')], {
    cwd: work,
    env: { ...process.env, PORT: '3911' },
    stdout: 'ignore',
  }),
  Bun.spawn([binary], {
    cwd: work,
    env: {
      PORT: '3912',
      DB_PATH: join(work, 'blood.sqlite3'),
      WORDS_PATH: join(root, 'shared/src/likely-words.json'),
    },
    stderr: 'inherit',
  }),
]
const [typescript, blood] = ['http://127.0.0.1:3911', 'http://127.0.0.1:3912']

async function waitFor(base: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(`${base}/api/health`).catch(() => null)) return
    await Bun.sleep(100)
  }
  throw new Error(`${base} did not start`)
}

// A small seeded generator, so a failing run can be repeated.
let seed = 12345
const pick = <T>(list: T[]): T => {
  seed = (seed * 48271) % 2147483647
  return list[seed % list.length]!
}

const time = { [typescript!]: 0, [blood!]: 0 }
async function call(base: string, path: string, body?: unknown) {
  const start = performance.now()
  const response = await fetch(
    base + path,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        },
  )
  const json: any = await response.json().catch(() => null)
  time[base]! += performance.now() - start
  return { status: response.status, json }
}

/** Drop what the contract in `shared/src/api.ts` doesn't promise. */
function normalize({ status, json }: { status: number; json: any }) {
  // Error wording differs on purpose; the status is what clients act on.
  if (status >= 400) return { status }
  for (const step of json?.steps ?? []) {
    delete step.binSizes
    delete step.variance
  }
  return { status, json }
}

let compared = 0
const differences: string[] = []
async function compare(path: string, body?: unknown) {
  const [a, b] = [await call(typescript!, path, body), await call(blood!, path, body)]
  compared++
  if (!Bun.deepEquals(normalize(a), normalize(b))) {
    differences.push(
      `${path} ${JSON.stringify(body) ?? ''}\n  ts:    ${JSON.stringify(a)}\n  blood: ${JSON.stringify(b)}`,
    )
  }
}

try {
  await Promise.all([waitFor(typescript!), waitFor(blood!)])

  for (const limit of ['', '?limit=1', '?limit=100', '?limit=0', '?limit=101', '?limit=x'])
    await compare(`/api/answers${limit}`)

  await compare('/api/best-guess', { history: [] })
  const openers = ['CRATE', 'SALET', 'TRACE', 'ADIEU', 'PROUD', 'FUZZY', 'MAMMA']
  for (let game = 0; game < games; game++) {
    if (game && game % 20 === 0)
      console.error(`${game}/${games} games, ${differences.length} differ`)
    const answer = pick(LIKELY_WORDS)
    const opener = game % 3 === 0 ? pick(LIKELY_WORDS) : pick(openers)
    await compare('/api/auto-play', { answer, startingWord: opener })

    const history = [opener, pick(LIKELY_WORDS), pick(LIKELY_WORDS)]
      .slice(0, 1 + (game % 3))
      .map((word) => ({ word, key: evaluate(word, answer) }))
    await compare('/api/best-guess', { history })
  }

  // Input handling.
  await compare('/api/auto-play', { answer: ' crane ' })
  await compare('/api/auto-play', { answer: 'ZZZZZ' })
  await compare('/api/auto-play', { answer: 'ab' })
  await compare('/api/best-guess', {
    history: [{ word: 'crate', key: 'gx??y' }],
  })
  await compare('/api/best-guess', { history: [{ word: 'CRATE', key: 'GG' }] })
  await compare('/api/best-guess', {
    history: [{ word: 'QQQQQ', key: 'GGGGG' }],
  })
  await compare('/api/best-guess', {})

  // Intended difference: Express answers malformed JSON with a 500.
  const malformed = await call(blood!, '/api/auto-play', 'not json')
  if (malformed.status !== 400) differences.push(`malformed JSON: blood ${malformed.status}`)
} finally {
  for (const server of servers) server.kill()
  rmSync(work, { recursive: true, force: true })
}

console.log(`${compared} requests compared, ${differences.length} differ`)
console.log(differences.slice(0, 15).join('\n'))
console.log(
  `total time: ts ${(time[typescript!]! / 1000).toFixed(1)}s, blood ${(time[blood!]! / 1000).toFixed(1)}s`,
)
process.exit(differences.length ? 1 : 0)
