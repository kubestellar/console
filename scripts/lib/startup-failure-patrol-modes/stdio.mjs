/**
 * startup-failure-patrol-modes/stdio.mjs
 *
 * The patrol CLI's stdin reader (issue #25830, the entry-script
 * split): patrol-body pipes list-runs output in on fd 0, and an
 * empty or closed stdin is an empty window table, not an error (a
 * clean window's comment body still renders).
 */
import { readFileSync } from 'node:fs'

export function readFileSyncUtf8() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}
