import type { FlushTicket, Handoff, Snapshot } from './types'
import { meta } from './workspace'

function download(name: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  download(meta.slug + '-' + run.id.slice(0, 8) + '.json', { workspace: meta.title, run, handoff: handoff ?? null })
}

export function exportFlushTicket(ticket: FlushTicket, roundId: string) {
  download(meta.slug + '-flush-' + ticket.id.slice(0, 8) + '.json', { workspace: meta.title, roundId, ticket })
}
