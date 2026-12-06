import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { clock, emptyFlush, minuteOf, roundIdFor, viewRound } from '../domain/flush'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import type { CupPosition, CupSample, FlushRoundState, FlushState, Item, Parameters, Role, Snapshot, State } from './types'

type CupDraft = { branch: string; position: CupPosition; ml: number; minutes: number; startAt: string; enteredAt?: string }

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], flush: emptyFlush(), role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function patchRound(id: string, patch: Partial<FlushRoundState>): FlushState {
    const existing = current.flush.roundStates[id] ?? { pipeAt: '', plannedOpen: '', opened: '', openedAt: '', openedRecommendation: '', note: '', updatedAt: '' }
    return {
      ...current.flush,
      roundStates: { ...current.flush.roundStates, [id]: { ...existing, ...patch, updatedAt: clock(current.flush.nowMinute) } },
    }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },

    setNow(minute: number) {
      if (current.role === 'reader') return '访客仅可查看。'
      const value = Math.max(0, Math.min(1439, Math.round(minute)))
      if (!Number.isFinite(value)) return '请填写有效的分钟数。'
      return commit({ ...current, flush: { ...current.flush, nowMinute: value } })
    },
    addCup(raw: CupDraft) {
      if (current.role !== 'operator') return '请切换到录入员登记量杯。'
      if (!raw.branch || !raw.position) return '请选择支路和杯位。'
      if (!Number.isFinite(Number(raw.ml)) || Number(raw.ml) <= 0) return '量杯读数需大于零。'
      if (!Number.isFinite(Number(raw.minutes)) || Number(raw.minutes) <= 0 || Number(raw.minutes) > 60) return '采样时长需在 1 至 60 分钟之间。'
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.startAt)) return '请填写有效的采样开始时间（HH:MM）。'
      const enteredAt = raw.enteredAt && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.enteredAt) ? raw.enteredAt : clock(current.flush.nowMinute)
      const cup: CupSample = {
        id: 'C' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        roundId: roundIdFor(raw.startAt),
        branch: raw.branch,
        position: raw.position,
        ml: Number(raw.ml),
        minutes: Number(raw.minutes),
        startAt: raw.startAt,
        enteredAt,
      }
      return commit({ ...current, flush: { ...current.flush, samples: [cup, ...current.flush.samples] } })
    },
    movePipe(roundId: string, branch: string) {
      if (current.role !== 'operator' && current.role !== 'reviewer') return '请切换到录入员或复核员登记落管。'
      if (!branch) return '请选择落管支路。'
      if (current.flush.tickets.some(ticket => ticket.roundId === roundId)) return '本轮冲洗单已签发，落管位置已锁定。'
      return commit({ ...current, flush: patchRound(roundId, { pipeAt: branch }) })
    },
    openValve(roundId: string, branch: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后登记开阀。'
      if (!branch) return '请选择实际开阀的支路。'
      if (current.flush.roundStates[roundId]?.opened) return '本轮开阀已登记；如需更正请撤销后再登记。'
      const recommendation = viewRound(current.flush, roundId).rows[0]?.branch ?? ''
      const next = patchRound(roundId, {
        opened: branch,
        openedAt: clock(current.flush.nowMinute),
        openedRecommendation: recommendation,
        plannedOpen: branch,
      })
      return commit({ ...current, flush: next })
    },
    undoOpen(roundId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员撤销开阀登记。'
      return commit({ ...current, flush: patchRound(roundId, { opened: '', openedAt: '', openedRecommendation: '' }) })
    },
    issueTicket(roundId: string, note: string, snapshot: { recommendation: string; pipeAt: string; opened: string }) {
      if (current.role !== 'reviewer') return '请切换到复核员签发冲洗单。'
      if (!note.trim()) return '请填写交接说明。'
      if (!snapshot.recommendation) return '同轮首尾杯未齐，暂不能签发冲洗单。'
      if (current.flush.tickets.some(ticket => ticket.roundId === roundId)) return '本轮冲洗单已签发。'
      const ticket = {
        id: crypto.randomUUID(),
        roundId,
        at: new Date().toISOString(),
        note: note.trim(),
        recommended: snapshot.recommendation,
        pipeAt: snapshot.pipeAt,
        opened: snapshot.opened,
        sampleIds: viewRound(current.flush, roundId).valid.map(cup => cup.id),
      }
      return commit({ ...current, flush: { ...current.flush, tickets: [ticket, ...current.flush.tickets] } })
    },
  }
}

export const workspace = createWorkspace()
