import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { json, makeHabit, mockFetch } from '../test/utils'
import type { Habit } from '../types'
import { useHabitsStore } from './habits'

beforeEach(() => {
  setActivePinia(createPinia())
})

// A fetch whose responses resolve only when the test says so
const deferredFetch = () => {
  let respond!: (response: Response) => void
  const fetch = mockFetch(() => {
    throw new Error('replaced below')
  })
  fetch.mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve
      })
  )
  return { fetch, respond: (response: Response) => respond(response) }
}

describe('useHabitsStore', () => {
  it('loads the habits', async () => {
    const habit = makeHabit()
    mockFetch(() => json([habit]))
    const store = useHabitsStore()

    await store.load()

    expect(store.status).toBe('ready')
    expect(store.habits).toEqual([habit])
    expect(store.byId(habit.id)).toEqual(habit)
  })

  it('records a failed load', async () => {
    mockFetch(() => json({ error: 'Internal Server Error' }, 500))
    const store = useHabitsStore()

    await expect(store.load()).rejects.toThrow()
    expect(store.status).toBe('error')
  })

  it('adds a created habit and replaces an updated one', async () => {
    const store = useHabitsStore()
    const created = makeHabit({ title: 'Run' })
    mockFetch(() => json(created, 201))
    await store.create({ title: 'Run' })

    mockFetch(() => json({ ...created, title: 'Run far' }))
    await store.update(created.id, { title: 'Run far' })

    expect(store.habits.map((habit) => habit.title)).toEqual(['Run far'])
  })

  it('drops a deleted habit', async () => {
    const store = useHabitsStore()
    store.habits = [makeHabit(), makeHabit()]
    const [first, second] = store.habits
    mockFetch(() => json(null, 204))

    await store.remove(first!.id)

    expect(store.habits).toEqual([second])
  })

  it('shows an entry at once, then swaps in the saved one', async () => {
    const store = useHabitsStore()
    const habit = makeHabit()
    store.habits = [habit]
    const { respond } = deferredFetch()

    const pending = store.track(habit.id)
    const shown = store.habits[0]!.tracks
    expect(shown).toHaveLength(1)
    expect(shown[0]!.id).toBeLessThan(0)

    respond(json({ id: 42, habitId: habit.id, date: '2026-10-13T10:00:00.000Z' }, 201))
    await pending

    expect(store.habits[0]!.tracks).toEqual([{ id: 42, date: '2026-10-13T10:00:00.000Z' }])
  })

  it('takes the entry back out when the server refuses it', async () => {
    const store = useHabitsStore()
    store.habits = [makeHabit()]
    mockFetch(() => json({ error: 'Internal Server Error' }, 500))

    await expect(store.track(store.habits[0]!.id)).rejects.toThrow()

    expect(store.habits[0]!.tracks).toEqual([])
  })

  it('keeps entries oldest first when one is backdated', async () => {
    const store = useHabitsStore()
    store.habits = [
      makeHabit({
        tracks: [
          { id: 1, date: '2026-10-01T08:00:00.000Z' },
          { id: 3, date: '2026-10-03T08:00:00.000Z' }
        ]
      })
    ]
    mockFetch((_method, _url, body) =>
      json({ id: 2, habitId: 1, date: (body as { date: string }).date }, 201)
    )

    await store.track(store.habits[0]!.id, new Date('2026-10-02T08:00:00.000Z'))

    expect(store.habits[0]!.tracks.map((track) => track.id)).toEqual([1, 2, 3])
  })

  it('removes an entry, and puts it back if the server refuses', async () => {
    const store = useHabitsStore()
    const track = { id: 7, date: '2026-10-01T08:00:00.000Z' }
    store.habits = [makeHabit({ tracks: [track] })]
    const habitId = store.habits[0]!.id

    mockFetch(() => json({ error: 'Internal Server Error' }, 500))
    await expect(store.untrack(habitId, 7)).rejects.toThrow()
    expect(store.habits[0]!.tracks).toEqual([track])

    mockFetch(() => json(null, 204))
    await expect(store.untrack(habitId, 7)).resolves.toEqual(track)
    expect(store.habits[0]!.tracks).toEqual([])
  })

  it('picks up entries logged elsewhere when refreshed', async () => {
    const habit = makeHabit()
    const store = useHabitsStore()
    mockFetch(() => json([habit]))
    await store.load()

    const tracks = [{ id: 1, date: '2026-12-27T08:00:00.000Z' }]
    mockFetch(() => json([{ ...habit, tracks }]))
    await store.refresh()

    expect(store.byId(habit.id)!.tracks).toEqual(tracks)
  })

  it('ignores a refresh that was overtaken by a tap', async () => {
    const habit = makeHabit()
    const store = useHabitsStore()
    mockFetch(() => json([habit]))
    await store.load()

    // The list is asked for, then a tap is saved before the old list arrives
    const stale = deferredFetch()
    const refreshing = store.refresh()
    const saved = { id: 7, habitId: habit.id, date: '2026-12-27T09:00:00.000Z' }
    mockFetch(() => json(saved, 201))
    await store.track(habit.id)
    stale.respond(json([{ ...habit, tracks: [] }]))
    await refreshing

    expect(store.byId(habit.id)!.tracks.map((track) => track.id)).toEqual([7])
  })

  describe('with a history longer than the list', () => {
    const at = (month: number) => `2024-0${month}-01T08:00:00.000Z`
    const track = (month: number) => ({ id: month, date: at(month) })
    const listed = () =>
      makeHabit({ tracks: [track(5), track(6)], earlier: { count: 4, first: at(1) } })

    // The list, and older entries two at a time
    const server = (habit: Habit) =>
      mockFetch((method, url) => {
        if (method === 'POST') return json({ id: 9, habitId: habit.id, date: at(3) }, 201)
        if (url.startsWith('/api/habits?')) return json([habit])
        const before = Number(new URL(url, 'http://test').searchParams.get('beforeId'))
        return json({
          tracks: [track(before - 2), track(before - 1)],
          earlier: before > 3 ? { count: before - 3, first: at(1) } : null
        })
      })
    const ids = (habit: Habit) => habit.tracks.map((entry) => entry.id)

    it('asks for the last year or so', async () => {
      const fetch = server(listed())
      await useHabitsStore().load()

      const since = new URL(String(fetch.mock.calls[0]![0]), 'http://test').searchParams.get(
        'since'
      )
      const days = (Date.now() - Date.parse(since!)) / 86_400_000
      expect(days).toBeGreaterThanOrEqual(400)
      expect(days).toBeLessThan(402)
    })

    it('fetches the rest in pieces, once for everyone who asks', async () => {
      const habit = listed()
      const fetch = server(habit)
      const store = useHabitsStore()
      await store.load()

      await Promise.all([store.loadHistory(habit.id), store.loadHistory(habit.id)])

      expect(ids(store.byId(habit.id)!)).toEqual([1, 2, 3, 4, 5, 6])
      expect(store.byId(habit.id)!.earlier).toBeNull()
      expect(fetch).toHaveBeenCalledTimes(3)
    })

    it('keeps it through a refresh, unless it changed elsewhere', async () => {
      const habit = listed()
      server(habit)
      const store = useHabitsStore()
      await store.load()
      await store.loadHistory(habit.id)

      server({ ...habit, tracks: [...habit.tracks, track(7)] })
      await store.refresh()
      expect(ids(store.byId(habit.id)!)).toEqual([1, 2, 3, 4, 5, 6, 7])

      server({ ...habit, earlier: { count: 3, first: at(1) } })
      await store.refresh()
      expect(ids(store.byId(habit.id)!)).toEqual([5, 6])
      expect(store.byId(habit.id)!.earlier).toEqual({ count: 3, first: at(1) })
    })

    it('fits an entry from that time in among the others', async () => {
      const habit = listed()
      server(habit)
      const store = useHabitsStore()
      await store.load()

      await store.track(habit.id, new Date(at(3)))

      expect(ids(store.byId(habit.id)!)).toEqual([1, 2, 3, 9, 4, 5, 6])
    })
  })

  it("doesn't bring habits back after a logout", async () => {
    const stale = deferredFetch()
    const store = useHabitsStore()
    const loading = store.load()

    store.reset()
    stale.respond(json([makeHabit()]))
    await loading

    expect(store.habits).toEqual([])
    expect(store.status).toBe('idle')
  })
})
