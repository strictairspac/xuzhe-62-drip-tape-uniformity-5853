import type { CupPosition, CupSample, FlushRoundState, FlushState } from '../core/types'

export type FlushSettings = { bellAt: string; regulateAt: string; carryMin: number }
/** Bell opens the flush valve; the pressure-regulation minute voids any cup spanning it. */
export const flushSettings: FlushSettings = { bellAt: '09:30', regulateAt: '09:16', carryMin: 5 }
export const branches = ['甲支路', '乙支路'] as const
export const activeRound = 'R0930'

export const minuteOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
export const clock = (minute: number) => {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
export const roundLabel = (id: string) => (id.startsWith('R') ? `${id.slice(1, 3)}:${id.slice(3, 5)}` : id)

/** A cup is filed by its sampling start, never by the time the reading was keyed in. */
export function roundIdFor(startAt: string) {
  const start = minuteOf(startAt)
  const bell = minuteOf(flushSettings.bellAt)
  if (start <= bell && start >= bell - 40) return activeRound
  return 'R' + startAt.replace(':', '')
}

export const blankRoundState = (): FlushRoundState => ({
  pipeAt: '', plannedOpen: '', opened: '', openedAt: '', openedRecommendation: '', note: '', updatedAt: '',
})

const seedCups: CupSample[] = [
  { id: 'D01', roundId: activeRound, branch: '甲支路', position: 'head', ml: 174, minutes: 6, startAt: '09:06', enteredAt: '09:12' },
  { id: 'D04', roundId: activeRound, branch: '甲支路', position: 'tail', ml: 110, minutes: 5, startAt: '09:07', enteredAt: '09:12' },
  { id: 'D05', roundId: activeRound, branch: '乙支路', position: 'head', ml: 146, minutes: 5, startAt: '09:07', enteredAt: '09:12' },
  { id: 'D02', roundId: activeRound, branch: '乙支路', position: 'tail', ml: 102, minutes: 3, startAt: '09:14', enteredAt: '09:20' },
]

export const emptyFlush = (): FlushState => ({
  activeRound,
  nowMinute: minuteOf('09:24'),
  roundStates: {},
  samples: seedCups.map(cup => ({ ...cup })),
  tickets: [],
})

export const isLateEntry = (cup: CupSample) => minuteOf(cup.enteredAt) > minuteOf(cup.startAt) + cup.minutes

export function sanitizeFlush(raw: unknown): FlushState {
  const fallback = emptyFlush()
  if (!raw || typeof raw !== 'object') return fallback
  const data = raw as Partial<FlushState>
  const seen = new Set<string>()
  const samples = Array.isArray(data.samples)
    ? data.samples.filter((cup): cup is CupSample => {
        if (!cup || typeof cup.id !== 'string' || typeof cup.roundId !== 'string' || !Number.isFinite(cup.ml) || cup.minutes <= 0) return false
        if (seen.has(cup.id)) return false
        seen.add(cup.id)
        return true
      })
    : fallback.samples
  return {
    activeRound: typeof data.activeRound === 'string' ? data.activeRound : fallback.activeRound,
    nowMinute: Number.isFinite(data.nowMinute) ? Number(data.nowMinute) : fallback.nowMinute,
    roundStates: data.roundStates && typeof data.roundStates === 'object' ? data.roundStates : {},
    samples,
    tickets: Array.isArray(data.tickets) ? data.tickets : [],
  }
}

export const cupsOf = (flush: FlushState, id: string) => flush.samples.filter(cup => cup.roundId === id)

export type Row = { branch: string; head: number; tail: number; change: number }
export type RoundView = {
  id: string
  nowMinute: number
  valid: CupSample[]
  tossed: CupSample[]
  pending: CupSample[]
  flows: Partial<Record<string, Partial<Record<CupPosition, number>>>>
  rows: Row[]
  missing: string[]
  tied: string[]
  complete: boolean
}

/**
 * Cups group by sampling start. A cup whose sampling window (start + minutes)
 * crosses the pressure-regulation minute is void. A cup keyed in after the viewed
 * clock has not arrived and stays pending.
 */
export function viewRound(flush: FlushState, id: string, nowMinute = flush.nowMinute): RoundView {
  const regulate = minuteOf(flushSettings.regulateAt)
  const valid: CupSample[] = []
  const tossed: CupSample[] = []
  const pending: CupSample[] = []
  for (const cup of cupsOf(flush, id)) {
    const start = minuteOf(cup.startAt)
    if (start <= regulate && start + cup.minutes > regulate) tossed.push(cup)
    else if (minuteOf(cup.enteredAt) > nowMinute) pending.push(cup)
    else valid.push(cup)
  }
  const flows: Partial<Record<string, Partial<Record<CupPosition, number>>>> = {}
  for (const cup of valid) {
    const cupFlows = flows[cup.branch] ?? {}
    if (cupFlows[cup.position] === undefined) cupFlows[cup.position] = cup.ml / cup.minutes * 0.06
    flows[cup.branch] = cupFlows
  }
  const seen = [...new Set(cupsOf(flush, id).map(cup => cup.branch))]
  const order = [...new Set([...branches, ...seen])]
  const missing = order.filter(branch => flows[branch]?.head === undefined || flows[branch]?.tail === undefined)
  const rows: Row[] = []
  for (const [branch, cup] of Object.entries(flows)) {
    if (!cup) continue
    const head = cup.head
    const tail = cup.tail
    if (head === undefined || tail === undefined || head <= 0) continue
    rows.push({ branch, head, tail, change: (head - tail) / head })
  }
  rows.sort((a, b) => b.change - a.change)
  const tied = rows.length > 1 && Math.abs(rows[0].change - rows[1].change) < 1e-9 ? rows.filter(row => Math.abs(row.change - rows[0].change) < 1e-9).map(row => row.branch) : []
  return { id, nowMinute, valid, tossed, pending, flows, rows, missing, tied, complete: missing.length === 0 }
}

export type Recommendation = { branch: string; row?: Row; tied: string[]; text: string; waiting: boolean }

/** Flush the branch whose head-to-tail flow drop ratio is largest in the same round. */
export function recommend(round: RoundView): Recommendation {
  const row = round.rows[0]
  if (!row) {
    return { branch: '', tied: [], waiting: true, text: round.missing.length ? `${round.missing.join('、')} 首尾杯未齐，暂无法比较降幅。` : '尚无同轮首尾流量。' }
  }
  return {
    branch: row.branch,
    row,
    tied: round.tied,
    waiting: false,
    text: `${row.branch} 首 ${row.head.toFixed(2)} → 尾 ${row.tail.toFixed(2)} L/h，降幅 ${(row.change * 100).toFixed(1)}%`,
  }
}

export const minutesLeft = (nowMinute: number) => minuteOf(flushSettings.bellAt) - nowMinute

/** Carrying the pipe takes 5 whole minutes, so arriving exactly at the bell counts. */
export function carryCheck(nowMinute: number) {
  const left = minutesLeft(nowMinute)
  return { left, feasible: left >= flushSettings.carryMin, exact: left === flushSettings.carryMin }
}

/** Reads the tail cup level at which `branch` overtakes the standing recommendation. */
export function overtake(round: RoundView, branch = '乙支路') {
  const standing = round.rows.find(row => row.branch !== branch)
  const head = round.flows[branch]?.head
  const headCup = round.valid.find(cup => cup.branch === branch && cup.position === 'head')
  if (!standing || standing.change <= 0 || head === undefined || !headCup) return undefined
  const equalFlow = head * (1 - standing.change)
  const equalMl = equalFlow * headCup.minutes / 0.06
  return {
    branch,
    standing: standing.branch,
    standingChange: standing.change,
    head,
    minutes: headCup.minutes,
    equalFlow,
    equalMl,
    text: `${branch}尾杯低于 ${equalMl.toFixed(1)} mL 改选${branch}；不低于该值仍冲${standing.branch}。`,
    detail: `${branch}首杯 ${head.toFixed(2)} L/h，${standing.branch}降幅 ${(standing.change * 100).toFixed(1)}%。尾杯读数等于 ${equalMl.toFixed(1)} mL 时两路降幅持平。`,
  }
}

export type DecisionKey =
  | 'no-data' | 'waiting-pipe' | 'consistent' | 'can-redirect' | 'cannot-redirect' | 'bell-passed'
  | 'opened-consistent' | 'opened-unlogged-pipe' | 'opened-flip' | 'opened-mismatch' | 'opened-pipe-mismatch'

export type Decision = {
  nowMinute: number
  round: RoundView
  recommendation: Recommendation
  pipeAt: string
  plannedOpen: string
  opened: string
  openedRecommendation: string
  statusKey: DecisionKey
  status: string
  detail: string
  minutesLeft: number
  canRedirect: boolean
  redirectFeasible: boolean
  exact: boolean
  beforeBell: boolean
  lateBranch?: string
  overtake?: ReturnType<typeof overtake>
  mismatched: boolean
}

/**
 * Resolves three separate facts: what the same-round drop ratio recommends, where
 * the pipe physically sits, and which valve actually opened. A late tail cup can
 * overturn the recommendation; a redirect before the bell only happens when the
 * remaining minutes still cover the carry.
 */
export function decide(flush: FlushState, id: string, nowMinute: number, pipeAtInput?: string, openedInput?: string): Decision {
  const state = flush.roundStates[id] ?? blankRoundState()
  const round = viewRound(flush, id, nowMinute)
  const recommendation = recommend(round)
  const pipeAt = pipeAtInput ?? state.pipeAt
  const opened = openedInput ?? state.opened
  const openedRecommendation = state.openedRecommendation
  const carry = carryCheck(nowMinute)
  const lateTail = round.valid.find(cup => isLateEntry(cup) && cup.position === 'tail')
  const threshold = !round.complete && round.flows['乙支路']?.head !== undefined && round.rows.some(row => row.branch !== '乙支路') ? overtake(round) : undefined
  const canRedirect = !recommendation.waiting && !!pipeAt && pipeAt !== recommendation.branch
  const beforeBell = nowMinute < minuteOf(flushSettings.bellAt)
  let plannedOpen = opened || state.plannedOpen
  let statusKey: DecisionKey
  let status: string
  let detail: string
  if (recommendation.waiting) {
    plannedOpen = opened || pipeAt
    statusKey = 'no-data'
    status = '等待首尾杯'
    detail = recommendation.text
  } else if (!pipeAt && !opened) {
    plannedOpen = recommendation.branch
    statusKey = 'waiting-pipe'
    status = '待定管位'
    detail = `建议冲${recommendation.branch}；管还没有落到具体支路。`
  } else if (opened) {
    plannedOpen = opened
    if (opened === recommendation.branch && pipeAt === opened) {
      statusKey = 'opened-consistent'
      status = '建议、落管与开阀一致'
      detail = `管在${opened}，实际开${opened}。`
    } else if (opened === recommendation.branch && !pipeAt) {
      statusKey = 'opened-unlogged-pipe'
      status = '已开阀，落管未登记'
      detail = `实际开${opened}，建议一致；请补登搬管前的落管位置。`
    } else if (opened === recommendation.branch) {
      statusKey = 'opened-pipe-mismatch'
      status = '开阀与落管不一致'
      detail = `登记落管在${pipeAt}，实际开${opened}；若未搬管请更正落管。`
    } else if (openedRecommendation && openedRecommendation === opened) {
      statusKey = 'opened-flip'
      status = '开阀后建议反超'
      detail = `开阀时建议${openedRecommendation}，之后乙尾杯归轮使建议变为${recommendation.branch}；本轮实际开${opened}。`
    } else {
      statusKey = 'opened-mismatch'
      status = '开阀与建议不一致'
      detail = `建议冲${recommendation.branch}，实际开${opened}。`
    }
  } else if (!beforeBell) {
    plannedOpen = pipeAt || recommendation.branch
    statusKey = 'bell-passed'
    status = '铃响已过，按现位开阀'
    detail = pipeAt && pipeAt !== recommendation.branch
      ? `管在${pipeAt}，建议${recommendation.branch}，但已过开阀时刻，只能开${pipeAt}；请登记实开阀。`
      : `铃响已过，按建议开${recommendation.branch}；请登记实开阀。`
  } else if (!canRedirect) {
    plannedOpen = recommendation.branch
    statusKey = 'consistent'
    status = lateTail ? '晚杯归轮，建议即落管' : '建议与管位一致'
    detail = `管已在${pipeAt}，与建议一致。`
  } else if (carry.feasible) {
    plannedOpen = recommendation.branch
    statusKey = 'can-redirect'
    status = carry.exact ? '刚好赶得上改派' : '开阀前可改派'
    detail = `管在${pipeAt}，距铃响 ${carry.left} 分钟，搬管需 ${flushSettings.carryMin} 分钟，可改派到${recommendation.branch}。`
  } else {
    plannedOpen = pipeAt
    statusKey = 'cannot-redirect'
    status = '赶不上改派'
    detail = `管在${pipeAt}，距铃响只剩 ${Math.max(carry.left, 0)} 分钟，搬管需 ${flushSettings.carryMin} 分钟，只能开${pipeAt}。`
  }
  return {
    nowMinute,
    round,
    recommendation,
    pipeAt,
    plannedOpen,
    opened,
    openedRecommendation,
    statusKey,
    status,
    detail,
    minutesLeft: carry.left,
    canRedirect,
    redirectFeasible: carry.feasible,
    exact: carry.exact,
    beforeBell,
    lateBranch: lateTail?.branch,
    overtake: threshold,
    mismatched: !!opened && !recommendation.waiting && opened !== recommendation.branch,
  }
}

/** Pre-positioning advice at the current minute, before any valve is opened. */
export function prePosition(flush: FlushState, id: string, nowMinute = flush.nowMinute) {
  const decision = decide(flush, id, nowMinute)
  const carry = carryCheck(nowMinute)
  const completeBranches = decision.round.rows.map(row => row.branch)
  if (decision.round.rows.length !== 1) {
    return { branch: decision.recommendation.branch, ready: false, text: `${decision.round.rows.length} 条支路首尾已齐，按最大降幅直接选。`, feasible: carry.feasible, minutesLeft: carry.left }
  }
  const branch = decision.round.rows[0].branch
  const missing = decision.round.missing[0]
  return {
    branch,
    ready: true,
    text: `${completeBranches[0]}首尾已齐、${missing}缺尾杯。铃响前 ${carry.left >= 0 ? carry.left : 0} 分钟，把管先备到${branch}${carry.feasible ? '来得及' : '已赶不上'}。`,
    feasible: carry.feasible,
    minutesLeft: carry.left,
  }
}
