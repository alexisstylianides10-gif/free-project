// Applies database migrations. Local by default, or to the live database with --remote.
import { spawnSync } from 'node:child_process'
import settings from '../deployment.json' with { type: 'json' }

const remote = process.argv.includes('--remote')
if (remote && settings.databaseId === '00000000-0000-4000-8000-000000000000') {
  console.error('Set databaseId in deployment.json first. The README explains how to create the database.')
  process.exit(1)
}
const { status } = spawnSync('npx', ['cf', 'd1', 'migrations', 'apply', settings.databaseId, '--dir', 'worker/db/migrations', ...(remote ? [] : ['--local'])], { stdio: 'inherit' })
process.exit(status ?? 1)
