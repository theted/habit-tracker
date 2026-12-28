import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { Prisma, PrismaClient } from './generated/prisma/client.js'
import type {
  HabitCreate,
  HabitUpdate,
  MomentInput,
  MomentKind,
  TrackByName
} from './validation.js'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')

export const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL })
})

// Thrown when a row doesn't exist or belongs to someone else; both are a 404, so the API never
// confirms that another user's habit exists
export class NotFoundError extends Error {}

// Generous for one person, but a ceiling on what one account can make the server store and send
export const MAX_HABITS = 200
export const MAX_KEYS = 20

// The account is full of something; the message says what to do about it
export class LimitError extends Error {}

// Another of the user's habits has that name
export class NameTakenError extends Error {}

const assertRoomForHabit = async (userId: number) => {
  const count = await prisma.habit.count({ where: { userId } })
  if (count >= MAX_HABITS) {
    throw new LimitError(`The most is ${MAX_HABITS} habits, and you have ${count}.`)
  }
}

// P2025: the row to update or delete doesn't exist (or isn't the user's)
export const isNotFound = (err: unknown) =>
  err instanceof NotFoundError ||
  (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025')

// P2002: a unique constraint, which for users means the username is taken
export const isTaken = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'

export const isNameTaken = (err: unknown) => err instanceof NameTakenError || isTaken(err)

// Users

export const publicUser = { id: true, username: true, createdAt: true } satisfies Prisma.UserSelect

export const findUserByUsername = (username: string) =>
  prisma.user.findUnique({ where: { username } })

export const findUserById = (id: number) => prisma.user.findUnique({ where: { id } })

export const createUser = (username: string, passwordHash: string) =>
  prisma.user.create({ data: { username, passwordHash }, select: publicUser })

export const updateUser = (id: number, data: { username?: string; passwordHash?: string }) =>
  prisma.user.update({ where: { id }, data, select: publicUser })

// Habits, entries and sessions go with it (onDelete: Cascade)
export const deleteUser = (id: number) => prisma.user.delete({ where: { id } })

// Habits and entries, always scoped to the user asking

const habitSelect = {
  id: true,
  title: true,
  description: true,
  emoji: true,
  color: true,
  createdAt: true
} satisfies Prisma.HabitSelect

const trackSelect = { id: true, habitId: true, date: true } satisfies Prisma.TrackSelect

type HabitRow = Prisma.HabitGetPayload<{ select: typeof habitSelect }>
type TrackRow = Prisma.TrackGetPayload<{ select: typeof trackSelect }>

// What an answer left out of a habit's history, always its oldest part; null when nothing was
export type Earlier = { count: number; first: Date } | null

const forClient = ({ id, date }: TrackRow) => ({ id, date })

// What the API returns for a habit: its fields and its entries, oldest first. Stats are computed in
// the browser, where "today" means the viewer's day rather than the server's. An answer holds the
// newest entries, up to `most` of them in all, and each habit says what it leaves out.
const withEntries = async (
  habits: HabitRow[],
  where: Prisma.TrackWhereInput,
  most: number,
  since?: Date
) => {
  const [newest, totals] = await prisma.$transaction([
    prisma.track.findMany({
      where: { ...where, date: { gte: since } },
      select: trackSelect,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: most
    }),
    prisma.track.groupBy({
      by: ['habitId'],
      where,
      _count: { _all: true },
      _min: { date: true },
      orderBy: { habitId: 'asc' }
    })
  ])
  const sent = Map.groupBy(newest.reverse(), (track) => track.habitId)
  const all = new Map(totals.map((total) => [total.habitId, total]))
  return habits.map((habit) => {
    const tracks = (sent.get(habit.id) ?? []).map(forClient)
    const total = all.get(habit.id)
    const count = (total?._count._all ?? 0) - tracks.length
    const earlier: Earlier = count > 0 ? { count, first: total!._min.date! } : null
    return { ...habit, tracks, earlier }
  })
}

// Habit names are unique per user, whatever their case. That's compared here rather than in SQLite,
// whose lower() leaves everything but A to Z alone: Övning and övning would be two names. NFC, so
// it doesn't matter either whether an Ö came as one character or as an O and its dots.
const nameKey = (title: string) => title.normalize('NFC').toLowerCase()

const habitNameSelect = { id: true, title: true, emoji: true } satisfies Prisma.HabitSelect

// Databases from before that check may hold two habits whose names differ only by case. The one
// spelled exactly as asked comes first, then the oldest.
const findHabitByTitle = async (userId: number, title: string) => {
  const habits = await prisma.habit.findMany({
    where: { userId },
    select: habitNameSelect,
    orderBy: { id: 'asc' }
  })
  const key = nameKey(title)
  return (
    habits.find((habit) => habit.title === title) ??
    habits.find((habit) => nameKey(habit.title) === key)
  )
}

// Looking for a name and then writing it are two steps, and two requests at once (a hook firing
// twice) must not both find it free: one user's changes to their habits take turns
const turns = new Map<number, Promise<unknown>>()

const inTurn = <T>(userId: number, task: () => Promise<T>): Promise<T> => {
  const turn = (turns.get(userId) ?? Promise.resolve()).catch(() => {}).then(task)
  turns.set(userId, turn)
  const done = () => {
    if (turns.get(userId) === turn) turns.delete(userId)
  }
  turn.then(done, done)
  return turn
}

export const listHabits = async (userId: number, most: number, since?: Date) => {
  const habits = await prisma.habit.findMany({
    where: { userId },
    select: habitSelect,
    orderBy: { id: 'asc' }
  })
  return withEntries(habits, { habit: { userId } }, most, since)
}

export const getHabit = async (userId: number, id: number, most: number) => {
  const habit = await prisma.habit.findFirst({ where: { id, userId }, select: habitSelect })
  if (!habit) return undefined
  return (await withEntries([habit], { habitId: id }, most))[0]!
}

export const createHabit = (userId: number, input: HabitCreate) =>
  inTurn(userId, async () => {
    if (await findHabitByTitle(userId, input.title)) throw new NameTakenError()
    await assertRoomForHabit(userId)
    const habit = await prisma.habit.create({
      data: { ...input, user: { connect: { id: userId } } },
      select: habitSelect
    })
    return { ...habit, tracks: [], earlier: null }
  })

export const updateHabit = (userId: number, id: number, input: HabitUpdate, most: number) =>
  inTurn(userId, async () => {
    // Only a new name can clash. Habits that already share one stay editable, the form sends the
    // name along with every edit.
    if (input.title !== undefined) {
      const current = await prisma.habit.findFirst({ where: { id, userId } })
      const renamed = current && nameKey(current.title) !== nameKey(input.title)
      if (renamed && (await findHabitByTitle(userId, input.title))) throw new NameTakenError()
    }
    const habit = await prisma.habit.update({
      where: { id, userId },
      data: input,
      select: habitSelect
    })
    return (await withEntries([habit], { habitId: id }, most))[0]!
  })

// Its entries go with it (onDelete: Cascade)
export const deleteHabit = (userId: number, id: number) =>
  prisma.habit.delete({ where: { id, userId } })

const assertOwnHabit = async (userId: number, id: number) => {
  if (!(await prisma.habit.count({ where: { id, userId } }))) throw new NotFoundError()
}

// One habit's entries from before a moment (or its newest), up to `most` of them
export const listTracks = async (
  userId: number,
  habitId: number,
  most: number,
  before?: Date,
  beforeId?: number
) => {
  await assertOwnHabit(userId, habitId)
  const where: Prisma.TrackWhereInput = {
    habitId,
    ...(before && {
      OR: [{ date: { lt: before } }, ...(beforeId ? [{ date: before, id: { lt: beforeId } }] : [])]
    })
  }
  const [newest, all] = await prisma.$transaction([
    prisma.track.findMany({
      where,
      select: trackSelect,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: most
    }),
    prisma.track.aggregate({ where, _count: true, _min: { date: true } })
  ])
  const count = all._count - newest.length
  const earlier: Earlier = count > 0 ? { count, first: all._min.date! } : null
  return { tracks: newest.reverse().map(forClient), earlier }
}

export const addTrack = async (userId: number, habitId: number, date?: Date) => {
  await assertOwnHabit(userId, habitId)
  return prisma.track.create({ data: { habitId, ...(date && { date }) }, select: trackSelect })
}

// The second lock on habit names, behind the check in createHabit and updateHabit: a unique index,
// which covers A to Z only (all that SQLite's lower() knows). It's an expression index, which
// Prisma's schema can't express, and it is made here rather than by a migration: a migration would
// fail (and keep the container from starting) on a database that already holds duplicates. Those
// are listed in the log and left alone for the owner to merge, and the index waits until then.
export const ensureHabitTitleIndex = async () => {
  const duplicates = await prisma.$queryRaw<
    { userId: number; title: string; ids: string }[]
  >`SELECT userId, lower(title) AS title, group_concat(id) AS ids FROM Habit
    GROUP BY userId, lower(title) HAVING count(*) > 1`
  if (duplicates.length) {
    for (const { userId, title, ids } of duplicates) {
      console.warn(`Duplicate habit "${title}" for user ${userId} (habit ids ${ids})`)
    }
    console.warn('Not enforcing unique habit names until the duplicates are merged or renamed')
    return false
  }
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS "Habit_userId_title_nocase_key" ON "Habit"("userId", lower("title"))'
  )
  return true
}

// For scripts and hooks, which know a habit by its name (POST /api/track): logs an entry for the
// habit called that, ignoring case, and creates the habit first if there's none
export const trackByName = async (userId: number, input: TrackByName) => {
  const { habit, created } = await inTurn(userId, () => getOrCreateHabit(userId, input))
  const track = await prisma.track.create({
    data: { habitId: habit.id, ...(input.date && { date: input.date }) },
    select: trackSelect
  })
  return { habit, track, created }
}

const getOrCreateHabit = async (userId: number, { habit: title, emoji, color }: TrackByName) => {
  const existing = await findHabitByTitle(userId, title)
  if (existing) return { habit: existing, created: false }
  await assertRoomForHabit(userId)
  try {
    const habit = await prisma.habit.create({
      data: { userId, title, emoji, color },
      select: habitNameSelect
    })
    return { habit, created: true }
  } catch (err) {
    // Another process won the race; use its habit
    if (!isTaken(err)) throw err
    const habit = await findHabitByTitle(userId, title)
    if (!habit) throw err
    return { habit, created: false }
  }
}

export const deleteTrack = async (userId: number, id: number) => {
  const { count } = await prisma.track.deleteMany({ where: { id, habit: { userId } } })
  if (!count) throw new NotFoundError()
}

// Moments that AI agents report (server/mcp.ts), always scoped to the user whose key reported them

const momentSelect = {
  id: true,
  kind: true,
  note: true,
  agent: true,
  project: true,
  date: true
} satisfies Prisma.MomentSelect

// Oldest first, like a habit's entries; the stats are computed in the browser
export const listMoments = (userId: number) =>
  prisma.moment.findMany({ where: { userId }, select: momentSelect, orderBy: { date: 'asc' } })

export const createMoment = (userId: number, input: MomentInput) =>
  prisma.moment.create({ data: { ...input, userId }, select: momentSelect })

export const deleteMoment = async (userId: number, id: number) => {
  const { count } = await prisma.moment.deleteMany({ where: { id, userId } })
  if (!count) throw new NotFoundError()
}

// Newest first
export const recentMoments = (
  userId: number,
  { limit, kind, project }: { limit: number; kind?: MomentKind; project?: string }
) =>
  prisma.moment.findMany({
    where: { userId, kind, project },
    select: momentSelect,
    orderBy: { date: 'desc' },
    take: limit
  })

// How many moments fall in [from, to), grouped by one field
export const countMoments = async (
  userId: number,
  by: 'kind' | 'project' | 'agent',
  from: Date,
  to: Date
) => {
  const groups = await prisma.moment.groupBy({
    by: [by],
    where: { userId, date: { gte: from, lt: to } },
    _count: { _all: true }
  })
  return groups.map((group) => ({ key: group[by], count: group._count._all }))
}
