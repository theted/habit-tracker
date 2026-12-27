import { defineStore } from 'pinia'
import { ref } from 'vue'
import { habitsApi } from '../api/habits'
import type { Habit, HabitInput, Track } from '../types'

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

  // Fetches the list; false if it was overtaken and dropped
  const fetchList = async () => {
    const asked = version
    const list = await habitsApi.list()
    if (asked !== version || writing) return false
    habits.value = list
    return true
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
      const updated = await habitsApi.update(id, input)
      const index = habits.value.findIndex((habit) => habit.id === id)
      if (index !== -1) habits.value[index] = updated
      return updated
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
