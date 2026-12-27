import { copyFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'vitest'

// Test files can run side by side, so each gets its own copy of the database global-setup built.
// This runs before the test file imports db.ts, which reads DATABASE_URL.
const file = `node_modules/.tmp/api-${path.basename(expect.getState().testPath!)}.db`
copyFileSync('node_modules/.tmp/api-test.db', file)
process.env.DATABASE_URL = `file:./${file}`
