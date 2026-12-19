import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { backupBeforeMigrating, KEEP, pendingMigrations } from './backup.js'

const setUp = (applied: string[], onDisk: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'backup-'))
  const migrations = path.join(dir, 'migrations')
  for (const name of onDisk) mkdirSync(path.join(migrations, name), { recursive: true })
  const dbFile = path.join(dir, 'habits.db')
  const db = new DatabaseSync(dbFile)
  db.exec('CREATE TABLE _prisma_migrations (migration_name TEXT, finished_at TEXT)')
  db.exec('CREATE TABLE Habit (id INTEGER PRIMARY KEY, title TEXT)')
  db.exec("INSERT INTO Habit (title) VALUES ('Run')")
  for (const name of applied) {
    db.prepare('INSERT INTO _prisma_migrations VALUES (?, ?)').run(name, '2026-01-01')
  }
  db.close()
  return { dir, migrations, dbFile }
}

const backups = (dir: string) => readdirSync(dir).filter((name) => name.includes('premigrate'))

describe('backup before migrating', () => {
  it('snapshots the data when a migration is pending', () => {
    const { dir, migrations, dbFile } = setUp(['a'], ['a', 'b'])

    expect(pendingMigrations(dbFile, migrations)).toEqual(['b'])
    const made = backupBeforeMigrating(dbFile, migrations, new Date('2026-12-18T10:00:00Z'))

    expect(path.basename(made!)).toMatch(/^habits-premigrate-20261218T100000Z-[0-9a-f]{8}\.db$/)
    const copy = new DatabaseSync(made!, { readOnly: true })
    expect(copy.prepare('SELECT title FROM Habit').all()).toEqual([{ title: 'Run' }])
    copy.close()
    expect(backups(dir)).toHaveLength(1)
  })

  it('does nothing when everything is applied, or there is no database', () => {
    const { dir, migrations, dbFile } = setUp(['a', 'b'], ['a', 'b'])

    expect(backupBeforeMigrating(dbFile, migrations)).toBeNull()
    expect(backupBeforeMigrating(path.join(dir, 'new.db'), migrations)).toBeNull()
    writeFileSync(path.join(dir, 'empty.db'), '')
    expect(backupBeforeMigrating(path.join(dir, 'empty.db'), migrations)).toBeNull()
    expect(backups(dir)).toEqual([])
    expect(existsSync(dbFile)).toBe(true)
  })

  it('keeps only the newest few', () => {
    const { dir, migrations, dbFile } = setUp([], ['a'])
    for (let day = 1; day <= KEEP + 2; day++) {
      mkdirSync(path.join(migrations, `m${day}`))
      backupBeforeMigrating(dbFile, migrations, new Date(Date.UTC(2026, 11, day)))
    }

    const kept = backups(dir)
    expect(kept).toHaveLength(KEEP)
    expect(kept[0]).toContain('20261203')
  })

  it('makes one copy for a set of pending migrations, however often it restarts', () => {
    const { dir, migrations, dbFile } = setUp([], ['a'])
    const first = backupBeforeMigrating(dbFile, migrations, new Date('2026-12-18T10:00:00Z'))
    for (let i = 1; i <= KEEP + 2; i++) {
      expect(
        backupBeforeMigrating(dbFile, migrations, new Date(Date.UTC(2026, 11, 19, i)))
      ).toBeNull()
    }

    expect(backups(dir)).toEqual([path.basename(first!)])
  })
})
