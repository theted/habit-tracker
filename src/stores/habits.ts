import { startOfDay, subDays } from 'date-fns'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { habitsApi } from '../api/habits'
import type { Habit, HabitInput, Track } from '../types'

// How far back the list of habits goes: enough for the home page, the past year and, in January,
// the year before. What came before that is fetched for the pages that add everything up.
export const LISTED_DAYS = 400
export const listedSince = (now: Date) => startOfDay(subDays(now, LISTED_DAYS))

// Keeps tracks oldest first, which is the order the API returns them in
const insertTrack = (habit: Habit, track: Track) => {
  const index = habit.tracks.findIndex((existing) => existing.date > track.date)
  habit.tracks.splice(index === -1 ? habit.tracks.length : index, 0, track)
}

const removeTrack = (habit: Habit, trackId: number) => {
  const index = habit.tracks.findIndex((track) => track.id === trackId)
  return index === -1 ? undefined : habit.tracks.splice(index, 1)[0]
}

export const useHabitsStore = defineStore('habits', () => {
  const habits = ref<Habit[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const byId = (id: number) => habits.value.find((habit) => habit.id === id)

  // Counts changes made here. A list fetched before one of them is out of date when it arrives.
  let version = 0
  let writing = 0
  const write = async <T>(change: () => Promise<T>) => {
    writing++
    version++
    try {
      return await change()
    } finally {
      writing--
      version++
    }
  }

  // A habit from a new list, with the older entries that were fetched before, if they're still all
  // there is
  const keepHistory = (fresh: Habit): Habit => {
    const known = byId(fresh.id)
    if (!known || !fresh.earlier) return fresh
    const from = fresh.tracks[0]?.date
    const older = from ? known.tracks.filter((track) => track.date < from) : known.tracks
    const same = older.length === fresh.earlier.count && older[0]?.date === fresh.earlier.first
    return same ? { ...fresh, tracks: [...older, ...fresh.tracks], earlier: null } : fresh
  }

  // Fetches the list; false if it was overtaken and dropped
  const fetchList = async () => {
    const asked = version
    const list = await habitsApi.list(listedSince(new Date()))
    if (asked !== version || writing) return false
    habits.value = list.map(keepHistory)
    return true
  }

  // Fetches what a habit's `earlier` stands for, an answer at a time, oldest last
  const fetchHistory = async (id: number) => {
    const session = generation
    for (let habit = byId(id); habit?.earlier; habit = byId(id)) {
      const oldest = habit.tracks.find((track) => track.id > 0)
      const page = await habitsApi.history(id, oldest)
      if (session !== generation) return
      const current = byId(id)
      // A new list may have come in meanwhile: then go on from what that holds
      if (!current || current.tracks.find((track) => track.id > 0)?.id !== oldest?.id) continue
      const have = new Set(current.tracks.map((track) => track.id))
      current.tracks = [...page.tracks.filter((track) => !have.has(track.id)), ...current.tracks]
      current.earlier = page.tracks.length ? page.earlier : null
    }
  }

  // The same request for everyone who asks while it's under way
  const histories = new Map<number, Promise<void>>()
  const loadHistory = (id: number) => {
    const loading = histories.get(id) ?? fetchHistory(id).finally(() => histories.delete(id))
    histories.set(id, loading)
    return loading
  }

  const load = async () => {
    status.value = habits.value.length ? status.value : 'loading'
    try {
      const session = generation
      // Overtaken by a change: ask again, unless it was a logout
      while (!(await fetchList())) {
        if (session !== generation) return
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      status.value = 'ready'
    } catch (err) {
      status.value = 'error'
      throw err
    }
  }

  // Catches up with other devices and hooks. Skipped, not retried, if something changes meanwhile:
  // there will be another chance.
  const refresh = async () => {
    if (writing) return
    await fetchList()
  }

  // Loads once; views call this on mount
  const ensureLoaded = () => (status.value === 'idle' ? load() : Promise.resolve())

  const create = (input: HabitInput) =>
    write(async () => {
      const habit = await habitsApi.create(input)
      habits.value.push(habit)
      return habit
    })

  const update = (id: number, input: Partial<HabitInput>) =>
    write(async () => {
      // Its fields only: the entries here may go back further, or be newer
      const { title, description, emoji, color, ...rest } = await habitsApi.update(id, input)
      const fields = { title, description, emoji, color }
      const habit = byId(id)
      return habit ? Object.assign(habit, fields) : { ...rest, ...fields }
    })

  const remove = (id: number) =>
    write(async () => {
      await habitsApi.remove(id)
      habits.value = habits.value.filter((habit) => habit.id !== id)
    })

  // Optimistic: the entry shows up at once, under a temporary negative id, and is taken back out
  // if the server refuses it
  let temporaryId = -1
  const track = (habitId: number, date?: Date) =>
    write(async () => {
      // An entry older than those listed belongs among the ones that aren't here yet
      if (date && date < listedSince(new Date())) await loadHistory(habitId)
      const habit = byId(habitId)
      if (!habit) throw new Error('Unknown habit')
      const pending: Track = { id: temporaryId--, date: (date ?? new Date()).toISOString() }
      insertTrack(habit, pending)
      try {
        const saved = await habitsApi.addTrack(habitId, date)
        removeTrack(habit, pending.id)
        insertTrack(habit, { id: saved.id, date: saved.date })
        return saved
      } catch (err) {
        removeTrack(habit, pending.id)
        throw err
      }
    })

  const untrack = (habitId: number, trackId: number) =>
    write(async () => {
      const habit = byId(habitId)
      const removed = habit && removeTrack(habit, trackId)
      if (!habit || !removed) return
      try {
        await habitsApi.removeTrack(trackId)
      } catch (err) {
        insertTrack(habit, removed)
        throw err
      }
      return removed
    })

  // For logging out, or in as someone else
  let generation = 0
  const reset = () => {
    generation++
    version++
    habits.value = []
    status.value = 'idle'
  }

  return {
    habits,
    status,
    byId,
    load,
    loadHistory,
    refresh,
    ensureLoaded,
    create,
    update,
    remove,
    track,
    untrack,
    reset
  }
})
