import type { Earlier, Habit, HabitInput, Track } from '../types'
import { request } from './client'

export const habitsApi = {
  // Every habit, with its entries from `since` on
  list: (since: Date) => request<Habit[]>('GET', `habits?since=${since.toISOString()}`),
  // A habit's entries from before `oldest`, or its newest; as many as fit in one answer
  history: (habitId: number, oldest?: Track) =>
    request<{ tracks: Track[]; earlier: Earlier | null }>(
      'GET',
      `habits/${habitId}/tracks${oldest ? `?before=${oldest.date}&beforeId=${oldest.id}` : ''}`
    ),
  create: (input: HabitInput) => request<Habit>('POST', 'habits', input),
  update: (id: number, input: Partial<HabitInput>) =>
    request<Habit>('PATCH', `habits/${id}`, input),
  remove: (id: number) => request<void>('DELETE', `habits/${id}`),
  // Without a date the server stamps the entry with its own clock
  addTrack: (habitId: number, date?: Date) =>
    request<Track & { habitId: number }>(
      'POST',
      `habits/${habitId}/tracks`,
      date ? { date: date.toISOString() } : {}
    ),
  removeTrack: (id: number) => request<void>('DELETE', `tracks/${id}`)
}
