import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, type AppOptions } from './app.js'
import { ensureHabitTitleIndex, prisma } from './db.js'
import { verifyPassword } from './passwords.js'
import { COOKIE } from './sessions.js'

// Rate limits are raised for everything but the test that checks them
const relaxed: AppOptions = {
  log: false,
  limits: { loginPerAccount: 1000, loginPerIp: 1000, signupsPerIp: 1000 }
}
const defaultApp = createApp(relaxed)

// Requests carry the Origin a browser would, or the CSRF check refuses them
const HOST = 'habits.test'
type App = ReturnType<typeof createApp>

// A browser: keeps its cookies between requests
const browser = (app: App = defaultApp) => {
  const agent = request.agent(app)
  const unsafe = (req: request.Test, body: object = {}) =>
    req.set('Host', HOST).set('Origin', `http://${HOST}`).send(body)
  return {
    get: (path: string) => agent.get(path).set('Host', HOST),
    post: (path: string, body?: object) => unsafe(agent.post(path), body),
    patch: (path: string, body: object) => unsafe(agent.patch(path), body),
    delete: (path: string, body?: object) => unsafe(agent.delete(path), body)
  }
}

let counter = 0
const PASSWORD = 'correct horse battery'

// A new browser with a new account, logged in
const signUp = async (app?: App) => {
  const username = `user${++counter}`
  const client = browser(app)
  const res = await client.post('/api/auth/register', { username, password: PASSWORD })
  expect(res.status).toBe(201)
  return Object.assign(client, { user: res.body.user as { id: number; username: string } })
}

const sessionCookie = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((cookie) => cookie.startsWith(`${COOKIE}=`))

const tokenOf = (res: request.Response) => sessionCookie(res)!.split(';')[0]!.split('=')[1]!

beforeEach(async () => {
  // Everything but the pre-accounts owner, who is put back without a password
  await prisma.user.deleteMany({ where: { id: { not: 1 } } })
  await prisma.track.deleteMany()
  await prisma.habit.deleteMany()
  await prisma.session.deleteMany()
  await prisma.moment.deleteMany()
  await prisma.apiToken.deleteMany()
  await prisma.user.update({ where: { id: 1 }, data: { username: 'owner', passwordHash: null } })
})

describe('health', () => {
  afterEach(() => vi.restoreAllMocks())

  it('tells anyone that the server and its database work', async () => {
    const res = await browser().get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true })
  })

  it('answers 503 without details when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('disk I/O error'))
    const res = await browser().get('/api/health')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ ok: false })
  })
})

describe('signing up', () => {
  it('reports nobody logged in, and whether sign-up is open', async () => {
    const res = await browser().get('/api/auth/status')
    expect(res.body).toEqual({ user: null, signupEnabled: true })
  })

  it('creates an account and logs it in with a locked-down cookie', async () => {
    const client = browser()

    const res = await client.post('/api/auth/register', { username: ' Ted ', password: PASSWORD })

    expect(res.status).toBe(201)
    expect(res.body.user).toMatchObject({ username: 'ted' })
    expect(res.body.user).not.toHaveProperty('passwordHash')
    const cookie = sessionCookie(res)!
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
    expect((await client.get('/api/auth/status')).body.user).toMatchObject({ username: 'ted' })
  })

  it('marks the cookie Secure, and sends HSTS, behind an HTTPS proxy', async () => {
    // As on the box: nginx terminates TLS and says so in X-Forwarded-Proto
    const res = await request(defaultApp)
      .post('/api/auth/register')
      .set('Host', HOST)
      .set('Origin', `https://${HOST}`)
      .set('X-Forwarded-Proto', 'https')
      .send({ username: 'ted', password: PASSWORD })

    expect(res.status).toBe(201)
    expect(sessionCookie(res)).toMatch(/; Secure/)
    expect(res.headers['strict-transport-security']).toBe('max-age=15552000')
  })

  it('stores an Argon2id hash, never the password', async () => {
    const client = await signUp()

    const user = await prisma.user.findUniqueOrThrow({ where: { id: client.user.id } })

    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect(user.passwordHash).not.toContain(PASSWORD)
  })

  it('treats usernames as case-insensitive', async () => {
    await browser().post('/api/auth/register', { username: 'ted', password: PASSWORD })

    const res = await browser().post('/api/auth/register', { username: 'TED', password: PASSWORD })

    expect(res.status).toBe(409)
    expect(res.body.issues).toEqual([{ path: 'username', message: 'That username is taken' }])
  })

  it.each([
    ['a short username', { username: 'ab', password: PASSWORD }, 'username'],
    ['a username with spaces', { username: 'ted s', password: PASSWORD }, 'username'],
    ['a short password', { username: 'ted', password: 'short' }, 'password'],
    ['a common password', { username: 'ted', password: 'Password123' }, 'password'],
    ['the username as password', { username: 'tedtedted', password: 'TedTedTed' }, 'password']
  ])('refuses %s', async (_case, body, path) => {
    const res = await browser().post('/api/auth/register', body)

    expect(res.status).toBe(400)
    expect(res.body.issues.map((issue: { path: string }) => issue.path)).toContain(path)
  })

  it('refuses when sign-up is closed', async () => {
    const closed = browser(createApp({ ...relaxed, signupEnabled: false }))

    expect((await closed.get('/api/auth/status')).body.signupEnabled).toBe(false)
    const res = await closed.post('/api/auth/register', { username: 'ted', password: PASSWORD })
    expect(res.status).toBe(403)
  })
})

describe('logging in and out', () => {
  it('logs in with the right password, whatever the username case', async () => {
    const { user } = await signUp()
    const client = browser()

    const res = await client.post('/api/auth/login', {
      username: user.username.toUpperCase(),
      password: PASSWORD
    })

    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({ id: user.id })
    expect((await client.get('/api/habits')).status).toBe(200)
  })

  it('gives the same answer for a wrong password and an unknown user', async () => {
    const { user } = await signUp()

    const wrong = await browser().post('/api/auth/login', {
      username: user.username,
      password: 'x'
    })
    const unknown = await browser().post('/api/auth/login', { username: 'nobody', password: 'x' })

    expect([wrong.status, unknown.status]).toEqual([401, 401])
    expect(wrong.body).toEqual(unknown.body)
    expect(sessionCookie(wrong)).toBeUndefined()
  })

  it("doesn't let anyone into an account that has no password yet", async () => {
    const res = await browser().post('/api/auth/login', { username: 'owner', password: 'anything' })
    expect(res.status).toBe(401)
  })

  it('logs out: the session is gone from the database and the cookie is cleared', async () => {
    const client = await signUp()

    const res = await client.post('/api/auth/logout')

    expect(res.status).toBe(204)
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/)
    expect(await prisma.session.count()).toBe(0)
    expect((await client.get('/api/habits')).status).toBe(401)
  })

  it('keeps only a hash of the session token', async () => {
    const res = await browser().post('/api/auth/register', { username: 'ted', password: PASSWORD })
    const token = tokenOf(res)

    const [session] = await prisma.session.findMany()

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(session!.id).toBe(createHash('sha256').update(token).digest('hex'))
  })

  it('refuses an expired session and deletes it', async () => {
    const client = await signUp()
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } })

    const res = await client.get('/api/habits')

    expect(res.status).toBe(401)
    expect(await prisma.session.count()).toBe(0)
  })

  it('extends a session that is in the second half of its life', async () => {
    const client = await signUp()
    const soon = new Date(Date.now() + 3 * 86_400_000)
    await prisma.session.updateMany({ data: { expiresAt: soon } })

    const res = await client.get('/api/habits')

    expect(res.status).toBe(200)
    expect(sessionCookie(res)).toBeDefined()
    const [session] = await prisma.session.findMany()
    expect(session!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000)
  })

  it('upgrades a hash made with weaker settings when the user logs in', async () => {
    const { user } = await signUp()
    // A real hash of the password, but with half the memory and one pass
    const { argon2Sync, randomBytes } = await import('node:crypto')
    const salt = randomBytes(16)
    const tag = argon2Sync('argon2id', {
      message: PASSWORD,
      nonce: salt,
      memory: 8192,
      passes: 1,
      parallelism: 1,
      tagLength: 32
    })
    const b64 = (buffer: Buffer) => buffer.toString('base64').replace(/=+$/, '')
    const stored = `$argon2id$v=19$m=8192,t=1,p=1$${b64(salt)}$${b64(tag)}`
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: stored } })

    const res = await browser().post('/api/auth/login', {
      username: user.username,
      password: PASSWORD
    })

    expect(res.status).toBe(200)
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
    expect(passwordHash).toMatch(/m=19456,t=2,p=1/)
    expect(await verifyPassword(passwordHash!, PASSWORD)).toBe(true)
  })

  it('slows down password guessing', async () => {
    const app = createApp({ ...relaxed, limits: { ...relaxed.limits, loginPerAccount: 3 } })
    const { user } = await signUp(app)
    const guess = () =>
      browser(app).post('/api/auth/login', { username: user.username, password: 'x' })

    for (let i = 0; i < 3; i++) expect((await guess()).status).toBe(401)
    const res = await guess()

    expect(res.status).toBe(429)
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
  })
})

describe('cross-site requests', () => {
  it('refuses a change without an Origin header', async () => {
    await signUp()
    const res = await request(defaultApp)
      .post('/api/auth/register')
      .set('Host', HOST)
      .send({ username: 'ted', password: PASSWORD })
    expect(res.status).toBe(403)
  })

  it('refuses a change from another site', async () => {
    const res = await request(defaultApp)
      .post('/api/auth/login')
      .set('Host', HOST)
      .set('Origin', 'https://evil.example')
      .send({ username: 'ted', password: PASSWORD })
    expect(res.status).toBe(403)
  })

  it('sends security headers', async () => {
    const res = await browser().get('/api/auth/status')

    expect(res.headers['content-security-policy']).toContain("default-src 'self'")
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(res.headers['content-security-policy']).toContain(
      "img-src 'self' data: https://visits.sundbergsolutions.se"
    )
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBe('DENY')
  })
})

describe('the account', () => {
  it('renames, given the current password', async () => {
    const client = await signUp()

    const wrong = await client.patch('/api/account', { currentPassword: 'x', username: 'ted' })
    const right = await client.patch('/api/account', { currentPassword: PASSWORD, username: 'Ted' })

    expect(wrong.status).toBe(403)
    expect(wrong.body.issues[0].path).toBe('currentPassword')
    expect(right.status).toBe(200)
    expect(right.body.user.username).toBe('ted')
  })

  it("can't take a username someone else has", async () => {
    const other = await signUp()
    const client = await signUp()

    const res = await client.patch('/api/account', {
      currentPassword: PASSWORD,
      username: other.user.username
    })

    expect(res.status).toBe(409)
  })

  it('changes the password and logs out every other device', async () => {
    const client = await signUp()
    const otherDevice = browser()
    await otherDevice.post('/api/auth/login', {
      username: client.user.username,
      password: PASSWORD
    })

    const res = await client.patch('/api/account', {
      currentPassword: PASSWORD,
      newPassword: 'a whole new password'
    })

    expect(res.status).toBe(200)
    expect((await client.get('/api/habits')).status).toBe(200)
    expect((await otherDevice.get('/api/habits')).status).toBe(401)
    const login = (password: string) =>
      browser().post('/api/auth/login', { username: client.user.username, password })
    expect((await login(PASSWORD)).status).toBe(401)
    expect((await login('a whole new password')).status).toBe(200)
  })

  it('holds a new password to the same rules as at sign-up', async () => {
    const client = await signUp()

    const res = await client.patch('/api/account', {
      currentPassword: PASSWORD,
      newPassword: '123'
    })

    expect(res.status).toBe(400)
    expect(res.body.issues[0].path).toBe('newPassword')
  })

  it('deletes the account with everything in it', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read' })).body
    await client.post(`/api/habits/${habit.id}/tracks`)

    expect((await client.delete('/api/account', { password: 'x' })).status).toBe(403)
    const res = await client.delete('/api/account', { password: PASSWORD })

    expect(res.status).toBe(204)
    expect(await prisma.habit.count()).toBe(0)
    expect(await prisma.track.count()).toBe(0)
    expect(await prisma.session.count()).toBe(0)
    expect((await client.get('/api/auth/status')).body.user).toBeNull()
  })
})

describe('privacy between users', () => {
  it("never shows, changes or deletes another user's habits and entries", async () => {
    const alice = await signUp()
    const bob = await signUp()
    const habit = (await alice.post('/api/habits', { title: 'Secret' })).body
    const track = (await alice.post(`/api/habits/${habit.id}/tracks`)).body

    expect((await bob.get('/api/habits')).body).toEqual([])
    expect((await bob.get(`/api/habits/${habit.id}`)).status).toBe(404)
    expect((await bob.patch(`/api/habits/${habit.id}`, { title: 'Mine' })).status).toBe(404)
    expect((await bob.delete(`/api/habits/${habit.id}`)).status).toBe(404)
    expect((await bob.post(`/api/habits/${habit.id}/tracks`)).status).toBe(404)
    expect((await bob.delete(`/api/tracks/${track.id}`)).status).toBe(404)

    const mine = await alice.get(`/api/habits/${habit.id}`)
    expect(mine.body).toMatchObject({ title: 'Secret', tracks: [{ id: track.id }] })
  })

  it('needs a login for everything but the status and the login itself', async () => {
    const anonymous = browser()
    expect((await anonymous.get('/api/habits')).status).toBe(401)
    expect((await anonymous.post('/api/habits', { title: 'Read' })).status).toBe(401)
    expect((await anonymous.patch('/api/account', { currentPassword: 'x' })).status).toBe(401)
  })
})

describe('habits', () => {
  it('creates a habit with defaults', async () => {
    const client = await signUp()

    const res = await client.post('/api/habits', { title: '  Read  ', userId: 1 })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      title: 'Read',
      description: null,
      emoji: '✨',
      color: 'violet',
      tracks: []
    })
    expect(Date.parse(res.body.createdAt)).not.toBeNaN()
    const row = await prisma.habit.findUniqueOrThrow({ where: { id: res.body.id } })
    expect(row.userId).toBe(client.user.id)
  })

  it('creates a habit with every field set', async () => {
    const client = await signUp()

    const res = await client.post('/api/habits', {
      title: 'Run',
      description: 'Three times a week',
      emoji: '🏃',
      color: 'emerald'
    })

    expect(res.body).toMatchObject({
      title: 'Run',
      description: 'Three times a week',
      emoji: '🏃',
      color: 'emerald'
    })
  })

  it.each([
    ['no title', {}, 'title'],
    ['a blank title', { title: '   ' }, 'title'],
    ['a title that is too long', { title: 'x'.repeat(61) }, 'title'],
    ['an unknown colour', { title: 'Read', color: 'beige' }, 'color'],
    ['an empty emoji', { title: 'Read', emoji: '' }, 'emoji']
  ])('rejects %s', async (_case, body, path) => {
    const client = await signUp()

    const res = await client.post('/api/habits', body)

    expect(res.status).toBe(400)
    expect(res.body.issues.map((issue: { path: string }) => issue.path)).toContain(path)
  })

  it('lists habits in creation order, each with its entries oldest first', async () => {
    const client = await signUp()
    const read = (await client.post('/api/habits', { title: 'Read' })).body
    await client.post('/api/habits', { title: 'Run' })
    await client.post(`/api/habits/${read.id}/tracks`, { date: '2026-03-02T09:00:00Z' })
    await client.post(`/api/habits/${read.id}/tracks`, { date: '2026-03-01T09:00:00Z' })

    const res = await client.get('/api/habits')

    expect(res.body.map((habit: { title: string }) => habit.title)).toEqual(['Read', 'Run'])
    expect(res.body[0].tracks.map((track: { date: string }) => track.date)).toEqual([
      '2026-03-01T09:00:00.000Z',
      '2026-03-02T09:00:00.000Z'
    ])
  })

  it('answers 404 for a habit that does not exist, and 400 for an id that is not one', async () => {
    const client = await signUp()
    expect((await client.get('/api/habits/12345')).status).toBe(404)
    expect((await client.get('/api/habits/abc')).status).toBe(400)
  })

  it('updates only the fields it is given, and clears a description set to ""', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read', description: 'Bed' })).body

    const res = await client.patch(`/api/habits/${habit.id}`, { color: 'sky', emoji: '📚' })
    expect(res.body).toMatchObject({ title: 'Read', description: 'Bed', color: 'sky', emoji: '📚' })

    const cleared = await client.patch(`/api/habits/${habit.id}`, { description: '' })
    expect(cleared.body.description).toBeNull()
    expect((await client.patch(`/api/habits/${habit.id}`, {})).status).toBe(400)
  })

  it('deletes a habit together with its entries', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read' })).body
    await client.post(`/api/habits/${habit.id}/tracks`)

    expect((await client.delete(`/api/habits/${habit.id}`)).status).toBe(204)
    expect((await client.get(`/api/habits/${habit.id}`)).status).toBe(404)
    expect(await prisma.track.count({ where: { habitId: habit.id } })).toBe(0)
  })
})

describe('entries', () => {
  it('logs an entry now, or backdated', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read' })).body
    const before = Date.now()

    const now = await client.post(`/api/habits/${habit.id}/tracks`)
    const then = await client.post(`/api/habits/${habit.id}/tracks`, {
      date: '2026-01-15T20:30:00+01:00'
    })

    expect(now.status).toBe(201)
    expect(Date.parse(now.body.date)).toBeGreaterThanOrEqual(before - 1000)
    expect(then.body.date).toBe('2026-01-15T19:30:00.000Z')
  })

  it.each([
    ['a date in the future', new Date(Date.now() + 3_600_000).toISOString()],
    ['something that is not a date', 'yesterday'],
    ['a date without a zone', '2026-01-15T20:30:00']
  ])('rejects %s', async (_case, date) => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read' })).body

    const res = await client.post(`/api/habits/${habit.id}/tracks`, { date })

    expect(res.status).toBe(400)
    expect(res.body.issues[0].path).toBe('date')
  })

  it('deletes an entry', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Read' })).body
    const track = (await client.post(`/api/habits/${habit.id}/tracks`)).body

    expect((await client.delete(`/api/tracks/${track.id}`)).status).toBe(204)
    expect((await client.get(`/api/habits/${habit.id}`)).body.tracks).toEqual([])
    expect((await client.delete(`/api/tracks/${track.id}`)).status).toBe(404)
  })
})

describe('a long history', () => {
  // Small enough to run into with a handful of entries
  const app = createApp({ ...relaxed, limits: { ...relaxed.limits, entriesPerAnswer: 4 } })
  const day = (n: number) => `2026-01-0${n}T08:00:00.000Z`

  const fill = async (userId: number, title: string, days: number[]) => {
    const { id } = await prisma.habit.create({ data: { title, userId } })
    // Not in order of date: entries can be backdated
    for (const n of [...days].reverse()) {
      await prisma.track.create({ data: { habitId: id, date: new Date(day(n)) } })
    }
    return id
  }
  const dates = (tracks: { date: string }[]) => tracks.map((track) => track.date)

  it('sends everything when it fits, and says there is nothing earlier', async () => {
    const client = await signUp(app)
    await fill(client.user.id, 'Read', [1, 2, 3])

    const [habit] = (await client.get('/api/habits')).body

    expect(dates(habit.tracks)).toEqual([day(1), day(2), day(3)])
    expect(habit.earlier).toBeNull()
  })

  it('sends the entries since a date, with how many came before and from when', async () => {
    const client = await signUp(app)
    await fill(client.user.id, 'Read', [1, 2, 3, 4])
    await fill(client.user.id, 'Run', [1])
    await fill(client.user.id, 'Swim', [])

    const res = await client.get(`/api/habits?since=${day(3)}`)

    expect(res.body.map((habit: { tracks: [] }) => dates(habit.tracks))).toEqual([
      [day(3), day(4)],
      [],
      []
    ])
    expect(res.body.map((habit: { earlier: unknown }) => habit.earlier)).toEqual([
      { count: 2, first: day(1) },
      { count: 1, first: day(1) },
      null
    ])
    expect((await client.get('/api/habits?since=soon')).status).toBe(400)
  })

  it('never sends more than the most, the newest first in line', async () => {
    const client = await signUp(app)
    const read = await fill(client.user.id, 'Read', [1, 2, 3, 4, 5, 6])
    await fill(client.user.id, 'Run', [5])

    const [habit, run] = (await client.get('/api/habits')).body
    const one = (await client.get(`/api/habits/${read}`)).body
    const edited = (await client.patch(`/api/habits/${read}`, { emoji: '📖' })).body

    expect(dates(habit.tracks)).toEqual([day(4), day(5), day(6)])
    expect(habit.earlier).toEqual({ count: 3, first: day(1) })
    expect(dates(run.tracks)).toEqual([day(5)])
    for (const alone of [one, edited]) {
      expect(dates(alone.tracks)).toEqual([day(3), day(4), day(5), day(6)])
      expect(alone.earlier).toEqual({ count: 2, first: day(1) })
    }
  })

  it('hands out the rest a page at a time, each entry once', async () => {
    const client = await signUp(app)
    const id = await fill(client.user.id, 'Read', [1, 2, 3, 3, 3, 3, 3, 4, 5])
    const everything = [1, 2, 3, 3, 3, 3, 3, 4, 5].map(day)

    let page = (await client.get(`/api/habits/${id}`)).body
    let tracks: { id: number; date: string }[] = page.tracks
    while (page.earlier) {
      const { id: oldest, date } = tracks[0]!
      page = (await client.get(`/api/habits/${id}/tracks?before=${date}&beforeId=${oldest}`)).body
      expect(page.tracks.length).toBeLessThanOrEqual(4)
      tracks = [...page.tracks, ...tracks]
    }

    expect(dates(tracks)).toEqual(everything)
    expect(new Set(tracks.map((track) => track.id)).size).toBe(9)
  })

  it("keeps someone else's history to themselves", async () => {
    const alice = await signUp(app)
    const bob = await signUp(app)
    const id = await fill(alice.user.id, 'Read', [1])
    await fill(bob.user.id, 'Read', [2])

    expect((await bob.get(`/api/habits/${id}/tracks`)).status).toBe(404)
    expect((await bob.get('/api/habits?since=2000-01-01T00:00:00Z')).body).toEqual([
      expect.objectContaining({
        tracks: [expect.objectContaining({ date: day(2) })],
        earlier: null
      })
    ])
  })
})

describe('agent keys', () => {
  it('creates a key and shows it once, storing only its hash', async () => {
    const client = await signUp()

    const res = await client.post('/api/tokens', { name: '  Laptop  ' })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ name: 'Laptop', lastUsedAt: null })
    expect(res.body.token).toMatch(/^hab_[\w-]{43}$/)
    const list = (await client.get('/api/tokens')).body
    expect(list).toEqual([
      { id: res.body.id, name: 'Laptop', createdAt: res.body.createdAt, lastUsedAt: null }
    ])
    const row = await prisma.apiToken.findUniqueOrThrow({ where: { id: res.body.id } })
    expect(row.hash).toBe(createHash('sha256').update(res.body.token).digest('hex'))
  })

  it('needs a name', async () => {
    const client = await signUp()

    const res = await client.post('/api/tokens', { name: '  ' })

    expect(res.status).toBe(400)
    expect(res.body.issues[0].path).toBe('name')
  })

  it("revokes a key, but not someone else's", async () => {
    const alice = await signUp()
    const bob = await signUp()
    const key = (await alice.post('/api/tokens', { name: 'Laptop' })).body

    expect((await bob.delete(`/api/tokens/${key.id}`)).status).toBe(404)
    expect((await alice.delete(`/api/tokens/${key.id}`)).status).toBe(204)
    expect((await alice.get('/api/tokens')).body).toEqual([])
  })
})

describe('tracking with a key', () => {
  // How a script or hook calls: a key, no cookie, no Origin
  const track = (token: string | undefined, body: object, app: App = defaultApp) => {
    const req = request(app).post('/api/track').set('Host', HOST)
    if (token) req.set('Authorization', `Bearer ${token}`)
    return req.send(body)
  }
  const keyFor = async (client: Awaited<ReturnType<typeof signUp>>) =>
    (await client.post('/api/tokens', { name: 'Hook' })).body as { id: number; token: string }

  it('logs an entry for the habit with that name, ignoring case', async () => {
    const client = await signUp()
    const habit = (await client.post('/api/habits', { title: 'Work on habit-tracker' })).body
    const { token } = await keyFor(client)

    const res = await track(token, { habit: '  work on HABIT-tracker ' })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      habit: { id: habit.id, title: 'Work on habit-tracker', emoji: '✨' },
      track: { habitId: habit.id },
      created: false
    })
    expect((await client.get(`/api/habits/${habit.id}`)).body.tracks).toHaveLength(1)
  })

  it("creates the habit when there's none by that name", async () => {
    const client = await signUp()
    const { token } = await keyFor(client)

    const res = await track(token, {
      habit: 'Run',
      emoji: '🏃',
      color: 'emerald',
      date: '2026-10-01T07:30:00Z'
    })

    expect(res.status).toBe(201)
    expect(res.body.created).toBe(true)
    const habits = (await client.get('/api/habits')).body
    expect(habits).toEqual([
      expect.objectContaining({
        title: 'Run',
        emoji: '🏃',
        color: 'emerald',
        tracks: [{ id: res.body.track.id, date: '2026-10-01T07:30:00.000Z' }]
      })
    ])
    // The next time, it's found
    expect((await track(token, { habit: 'run', emoji: '🚲' })).body.created).toBe(false)
    expect((await client.get('/api/habits')).body).toEqual([
      expect.objectContaining({ emoji: '🏃', tracks: [expect.anything(), expect.anything()] })
    ])
  })

  it("only reaches the key owner's habits", async () => {
    const alice = await signUp()
    const bob = await signUp()
    await alice.post('/api/habits', { title: 'Run' })
    const { token } = await keyFor(bob)

    expect((await track(token, { habit: 'Run' })).body.created).toBe(true)
    expect((await alice.get('/api/habits')).body[0].tracks).toEqual([])
  })

  describe('getting or creating the habit', () => {
    const dropIndex = () =>
      prisma.$executeRawUnsafe('DROP INDEX IF EXISTS "Habit_userId_title_nocase_key"')

    afterEach(async () => {
      await prisma.habit.deleteMany()
      await ensureHabitTitleIndex()
    })

    it('makes one habit when parallel calls name it, with or without the index', async () => {
      for (const withIndex of [true, false]) {
        await prisma.habit.deleteMany()
        if (withIndex) await ensureHabitTitleIndex()
        else await dropIndex()
        const client = await signUp()
        const { token } = await keyFor(client)

        const responses = await Promise.all(
          ['Work on X', 'work on x', 'WORK ON X', 'Work on X'].map((habit) =>
            track(token, { habit })
          )
        )

        expect(responses.map((res) => res.status)).toEqual([201, 201, 201, 201])
        expect(responses.filter((res) => res.body.created)).toHaveLength(1)
        const habits = (await client.get('/api/habits')).body
        expect(habits).toHaveLength(1)
        expect(habits[0].tracks).toHaveLength(4)
      }
    })

    it('refuses a second habit with the same name, ignoring case', async () => {
      await ensureHabitTitleIndex()
      const client = await signUp()
      const bob = await signUp()
      await client.post('/api/habits', { title: 'Run' })
      const other = (await client.post('/api/habits', { title: 'Walk' })).body

      const dup = await client.post('/api/habits', { title: 'run' })
      const rename = await client.patch(`/api/habits/${other.id}`, { title: 'RUN' })

      expect([dup.status, rename.status]).toEqual([409, 409])
      expect(dup.body.issues[0].path).toBe('title')
      expect((await bob.post('/api/habits', { title: 'Run' })).status).toBe(201)
    })

    // SQLite's lower(), which the index uses, only knows A to Z
    it('ignores case in every alphabet, and how an accent is encoded', async () => {
      const client = await signUp()
      const { token } = await keyFor(client)
      const { id } = (await client.post('/api/habits', { title: 'Övning' })).body
      const other = (await client.post('/api/habits', { title: 'Πρωί' })).body

      const answers = [
        await client.post('/api/habits', { title: 'övning' }),
        // Ö as O and a separate diaeresis, the way macOS writes it
        await client.post('/api/habits', { title: 'O\u0308VNING' }),
        await client.patch(`/api/habits/${other.id}`, { title: 'ÖVNING' })
      ]

      expect(answers.map((res) => res.status)).toEqual([409, 409, 409])
      expect(answers[2]!.body.issues[0].path).toBe('title')
      expect((await track(token, { habit: 'o\u0308vning' })).body.habit.id).toBe(id)
      // Its own name in another case is no clash
      const renamed = await client.patch(`/api/habits/${id}`, { title: 'övning' })
      expect([renamed.status, renamed.body.title]).toEqual([200, 'övning'])
    })

    it('makes one habit when parallel requests name it in different cases', async () => {
      const client = await signUp()

      const answers = await Promise.all(
        ['Övning', 'övning', 'ÖVNING'].map((title) => client.post('/api/habits', { title }))
      )

      expect(answers.map((res) => res.status).sort()).toEqual([201, 409, 409])
    })

    it('keeps habits that already share a name, and everything in them', async () => {
      const client = await signUp()
      const { token } = await keyFor(client)
      const make = (title: string) =>
        prisma.habit.create({
          data: { title, userId: client.user.id, tracks: { create: [{}, {}] } }
        })
      const [upper, lower] = [await make('Övning'), await make('övning')]

      // An edit that leaves the name alone, as the form sends it
      const edits = await Promise.all(
        [upper, lower].map(({ id, title }) =>
          client.patch(`/api/habits/${id}`, { title, emoji: '🎻' })
        )
      )
      // A script that spells a name exactly gets that habit, not the older one
      const logged = [
        await track(token, { habit: 'övning' }),
        await track(token, { habit: 'Övning' })
      ]

      expect(edits.map((res) => res.status)).toEqual([200, 200])
      expect(logged.map((res) => res.body.habit.id)).toEqual([lower.id, upper.id])
      const habits = (await client.get('/api/habits')).body as { title: string; tracks: [] }[]
      expect(habits.map(({ title, tracks }) => [title, tracks.length])).toEqual([
        ['Övning', 3],
        ['övning', 3]
      ])
    })

    it('leaves existing duplicates alone and waits to enforce the index', async () => {
      await dropIndex()
      const { user } = await signUp()
      await prisma.habit.createMany({
        data: ['Run', 'run'].map((title) => ({ title, userId: user.id }))
      })
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      expect(await ensureHabitTitleIndex()).toBe(false)

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Duplicate habit "run"'))
      warn.mockRestore()
      expect(await prisma.habit.count()).toBe(2)
    })
  })

  it('needs a valid key; a session is not enough', async () => {
    const client = await signUp()
    const key = await keyFor(client)
    await client.delete(`/api/tokens/${key.id}`)

    const responses = [
      await client.post('/api/track', { habit: 'Run' }),
      await track(undefined, { habit: 'Run' }),
      await track('hab_not-a-real-key', { habit: 'Run' }),
      await track(key.token, { habit: 'Run' })
    ]

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401])
    expect(responses[1]!.headers['www-authenticate']).toMatch(/^Bearer/)
    expect((await client.get('/api/habits')).body).toEqual([])
  })

  it('turns away bad input and pages on other sites', async () => {
    const client = await signUp()
    const { token } = await keyFor(client)
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString()

    const blank = await track(token, { habit: '  ' })
    const future = await track(token, { habit: 'Run', date: tomorrow })
    const crossSite = await request(defaultApp)
      .post('/api/track')
      .set('Host', HOST)
      .set('Origin', 'https://evil.example')
      .set('Authorization', `Bearer ${token}`)
      .send({ habit: 'Run' })

    expect(blank.status).toBe(400)
    expect(blank.body.issues[0].path).toBe('habit')
    expect(future.status).toBe(400)
    expect(crossSite.status).toBe(403)
    expect((await client.get('/api/habits')).body).toEqual([])
  })

  it('limits the entries a key logs per hour', async () => {
    const app = createApp({ ...relaxed, limits: { ...relaxed.limits, tracksPerHour: 2 } })
    const client = await signUp(app)
    const { token } = await keyFor(client)

    const statuses = []
    for (let i = 0; i < 3; i++) statuses.push((await track(token, { habit: 'Run' }, app)).status)

    expect(statuses).toEqual([201, 201, 429])
  })
})

describe('moments', () => {
  it("lists the user's own moments, oldest first", async () => {
    const alice = await signUp()
    const bob = await signUp()
    await prisma.moment.createMany({
      data: [
        { userId: alice.user.id, kind: 'good', note: 'Later', date: new Date('2026-10-02T10:00Z') },
        {
          userId: alice.user.id,
          kind: 'user_annoying',
          note: 'Earlier',
          project: 'kolla',
          agent: 'Claude Code',
          date: new Date('2026-10-01T10:00Z')
        },
        { userId: bob.user.id, kind: 'good', note: "Bob's", date: new Date('2026-10-01T12:00Z') }
      ]
    })

    const res = await alice.get('/api/moments')

    expect(res.body).toEqual([
      {
        id: expect.any(Number),
        kind: 'user_annoying',
        note: 'Earlier',
        project: 'kolla',
        agent: 'Claude Code',
        date: '2026-10-01T10:00:00.000Z'
      },
      expect.objectContaining({ note: 'Later', project: null, agent: null })
    ])
  })

  it("deletes a moment, but not someone else's", async () => {
    const alice = await signUp()
    const bob = await signUp()
    const moment = await prisma.moment.create({
      data: { userId: alice.user.id, kind: 'annoying', note: 'Flaky test' }
    })

    expect((await bob.delete(`/api/moments/${moment.id}`)).status).toBe(404)
    expect((await alice.delete(`/api/moments/${moment.id}`)).status).toBe(204)
    expect(await prisma.moment.count()).toBe(0)
  })

  it('serves the skill that goes with /mcp, as Markdown', async () => {
    const app = createApp({ ...relaxed, skillsDir: path.resolve('skills') })

    const res = await request(app).get('/skills/report-moments/SKILL.md')

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('text/markdown; charset=utf-8')
    expect(res.text).toMatch(/^---\nname: report-moments\n/)
    expect((await request(app).get('/skills/nope.md')).status).toBe(404)
  })
})

describe('the pages', () => {
  // A checkout under ~/.config, say, or a hidden folder of worktrees
  it('are served from a folder with a dot-directory in its path', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'habits-'))
    const distDir = path.join(root, '.hidden', 'dist')
    mkdirSync(path.join(distDir, 'assets'), { recursive: true })
    writeFileSync(path.join(distDir, 'index.html'), '<title>Habits</title>')
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'export {}')
    writeFileSync(path.join(distDir, '.secret'), 'no')
    const client = browser(createApp({ ...relaxed, distDir }))

    const pages = [await client.get('/'), await client.get('/habits/1')]
    const asset = await client.get('/assets/app.js')
    const hidden = await client.get('/.secret')

    for (const res of pages) {
      expect([res.status, res.text]).toEqual([200, '<title>Habits</title>'])
      expect(res.headers['cache-control']).toBe('no-cache')
    }
    expect(asset.status).toBe(200)
    // Hidden files inside the build still aren't served
    expect(hidden.text).not.toBe('no')
    rmSync(root, { recursive: true })
  })
})

describe('errors', () => {
  it('answers 404 with JSON for an unknown API path', async () => {
    const client = await signUp()
    const res = await client.get('/api/nope')

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Not Found' })
  })

  it('answers 400 for a body that is not JSON', async () => {
    const res = await request(defaultApp)
      .post('/api/auth/login')
      .set('Host', HOST)
      .set('Origin', `http://${HOST}`)
      .set('Content-Type', 'application/json')
      .send('{nope')

    expect(res.status).toBe(400)
  })
})

describe('limits', () => {
  it('treats an unreadable session cookie as logged out', async () => {
    const res = await browser().get('/api/auth/status').set('Cookie', `${COOKIE}=%E0%A4%A`)

    expect(res.status).toBe(200)
    expect(res.body.user).toBeNull()
  })

  it('keeps answers out of caches', async () => {
    const client = await signUp()

    const res = await client.get('/api/habits')

    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('caps the habits an account can have', async () => {
    const client = await signUp()
    await prisma.habit.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({ title: `Habit ${i}`, userId: client.user.id }))
    })

    const res = await client.post('/api/habits', { title: 'One more' })

    expect(res.status).toBe(409)
    expect(res.body.error).toContain('200 habits')
  })

  it('caps the agent keys an account can have', async () => {
    const client = await signUp()
    for (let i = 0; i < 20; i++) await client.post('/api/tokens', { name: `Key ${i}` })

    const res = await client.post('/api/tokens', { name: 'One more' })

    expect(res.status).toBe(409)
    expect(await prisma.apiToken.count({ where: { userId: client.user.id } })).toBe(20)
  })

  it('slows down a flood of entries', async () => {
    const client = await signUp(createApp({ ...relaxed, limits: { writesPerTenMinutes: 3 } }))
    const habit = (await client.post('/api/habits', { title: 'Tap' })).body
    const tap = () => client.post(`/api/habits/${habit.id}/tracks`)

    expect((await tap()).status).toBe(201)
    expect((await tap()).status).toBe(201)
    const res = await tap()

    expect(res.status).toBe(429)
    expect(res.headers['retry-after']).toBeDefined()
  })
})
