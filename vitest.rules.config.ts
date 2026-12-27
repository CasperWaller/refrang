/** The rules tests need the Firestore emulator, so they run on their own: npm run test:rules */
import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { include: ['tests/rules/*.test.ts'] } })
