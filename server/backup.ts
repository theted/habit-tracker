import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

// A copy of the database, taken before `prisma migrate deploy` runs (see the Dockerfile CMD), so
// a migration that goes wrong can be undone by putting the copy back. It lands next to the
// database as habits-premigrate-<UTC time>.db, and only the newest KEEP are kept.
export const KEEP = 5
const PREFIX = 'premigrate-'

const dbPathOf = (url: string) => path.resolve(url.replace(/^file:/, '').split('?')[0]!)

const migrationsIn = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : []

// Migrations on disk that the database hasn't finished applying. A database without Prisma's
// bookkeeping table has none applied.
export const pendingMigrations = (dbFile: string, migrationsDir: string) => {
  const db = new DatabaseSync(dbFile, { readOnly: true })
  try {
    const hasTable = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'")
      .get()
    const applied = new Set(
      hasTable
        ? (
            db
              .prepare(
                'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL'
              )
              .all() as { migration_name: string }[]
          ).map((row) => row.migration_name)
        : []
    )
    return migrationsIn(migrationsDir).filter((name) => !applied.has(name))
  } finally {
    db.close()
  }
}

const stamp = (now: Date) =>
  now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')

export const pruneBackups = (dbFile: string, keep = KEEP) => {
  const dir = path.dirname(dbFile)
  const base = path.basename(dbFile, path.extname(dbFile))
  const mine = readdirSync(dir)
    .filter((name) => name.startsWith(`${base}-${PREFIX}`) && name.endsWith('.db'))
    .sort() // the UTC stamp sorts oldest first
  for (const name of mine.slice(0, Math.max(0, mine.length - keep))) rmSync(path.join(dir, name))
}

// Returns the backup's path, or null when there was nothing to protect: no database yet, an empty
// one, or no pending migrations
export const backupBeforeMigrating = (
  dbFile: string,
  migrationsDir: string,
  now = new Date()
): string | null => {
  if (!existsSync(dbFile) || statSync(dbFile).size === 0) return null
  if (!pendingMigrations(dbFile, migrationsDir).length) return null
  const base = path.basename(dbFile, path.extname(dbFile))
  const target = path.join(path.dirname(dbFile), `${base}-${PREFIX}${stamp(now)}.db`)
  if (existsSync(target)) rmSync(target)
  const db = new DatabaseSync(dbFile)
  try {
    // A consistent snapshot even with a WAL, and compacted
    db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
  } finally {
    db.close()
  }
  pruneBackups(dbFile)
  return target
}

// Run as a script. A failed backup is reported but doesn't stop the app from starting: being
// down because of a full disk is worse than a migration without a safety copy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    const made = backupBeforeMigrating(dbPathOf(url), path.resolve('prisma', 'migrations'))
    console.log(made ? `Database backed up to ${made}` : 'No migrations pending; no backup made')
  } catch (err) {
    console.error('Pre-migration backup FAILED, continuing without one:', err)
  }
}
