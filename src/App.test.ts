import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from './App.vue'
import { usePageTitle } from './composables/usePageTitle'
import { flushPromises, json, mockFetch } from './test/utils'

const page = (title: string | undefined, text: string) =>
  defineComponent({
    setup: () => {
      usePageTitle(title)
      return () => h('p', text)
    }
  })

const mountApp = async () => {
  mockFetch(() => json([]))
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: page(undefined, 'Home') },
      { path: '/year', name: 'year', component: page('Your 2026', 'Year') },
      { path: '/agents', name: 'agents', component: page('Agents', 'Agents') },
      { path: '/settings', name: 'settings', component: page('Settings', 'Settings') },
      { path: '/login', name: 'login', component: page('Log in', 'Log in') }
    ]
  })
  await router.push('/')
  const wrapper = mount(App, {
    attachTo: document.body,
    // The real one, since a page has arrived when it starts to come in
    global: { plugins: [pinia, router], stubs: { transition: false } }
  })
  await flushPromises()
  return { wrapper, router }
}

describe('App', () => {
  it('leaves the first page to the browser, then moves on to the start of each new one', async () => {
    const { wrapper, router } = await mountApp()
    const main = wrapper.get('main').element
    expect(document.title).toBe('Habits')
    expect(document.activeElement).not.toBe(main)

    await router.push('/year')

    await vi.waitFor(() => expect(document.activeElement).toBe(main))
    expect(document.title).toBe('Your 2026 · Habits')
    expect(wrapper.get('p[aria-live]').text()).toBe('Your 2026 · Habits')
  })

  it('stays where it is when only the query changes', async () => {
    const { wrapper, router } = await mountApp()
    await router.push('/year')
    await vi.waitFor(() => expect(document.title).toBe('Your 2026 · Habits'))
    const link = wrapper.get('header a').element as HTMLElement
    link.focus()

    await router.push('/year?year=2025')
    await flushPromises()

    expect(document.activeElement).toBe(link)
  })

  it('has a way past the header', async () => {
    const { wrapper } = await mountApp()
    const skip = wrapper.get('button')
    expect(skip.text()).toBe('Skip to content')
    await skip.trigger('click')
    expect(document.activeElement).toBe(wrapper.get('main').element)
  })
})
