<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta, rowTime } from '../core/workspace'
import { exportFlushTicket } from '../core/exports'
import type { CupPosition } from '../core/types'
import { useWorkspace, workspace } from '../store'
import {
  carryCheck, clock, decide, flushSettings, minuteOf, prePosition, roundLabel, viewRound,
} from '../domain/flush'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const note = ref('')
const error = ref('')
const cupBranch = ref('甲支路')
const cupPosition = ref<CupPosition>('tail')
const cupMl = ref('')
const cupMinutes = ref('5')
const cupStart = ref('09:05')
const cupEntered = ref('')

const flush = computed(() => app.state.flush)
const round = computed(() => flush.value.activeRound)
const now = computed(() => flush.value.nowMinute)
const nowLabel = computed(() => clock(now.value))
const left = computed(() => minuteOf(flushSettings.bellAt) - now.value)
const carry = computed(() => carryCheck(now.value))
const view = computed(() => viewRound(flush.value, round.value, now.value))
const decision = computed(() => decide(flush.value, round.value, now.value))
const advice = computed(() => prePosition(flush.value, round.value, now.value))
const roundState = computed(() => flush.value.roundStates[round.value])
const pipeAt = computed(() => roundState.value?.pipeAt ?? '')
const opened = computed(() => roundState.value?.opened ?? '')
const ticket = computed(() => flush.value.tickets.find(item => item.roundId === round.value))
const pendingRedirect = computed(() => decision.value.canRedirect && !opened.value)
const redirectDeadline = computed(() => clock(minuteOf(flushSettings.bellAt) - flushSettings.carryMin))
const cups = computed(() => [...view.value.valid, ...view.value.pending, ...view.value.tossed]
  .sort((a, b) => minuteOf(a.startAt) - minuteOf(b.startAt) || (a.position === 'head' ? -1 : 1)))

function cupState(cup: { startAt: string; minutes: number; enteredAt: string }) {
  if (minuteOf(cup.enteredAt) > now.value) return { label: '待到杯', tone: 'neutral' as const }
  if (minuteOf(cup.startAt) <= minuteOf(flushSettings.regulateAt) && minuteOf(cup.startAt) + cup.minutes > minuteOf(flushSettings.regulateAt)) return { label: '作废 · 跨调压', tone: 'warn' as const }
  if (minuteOf(cup.enteredAt) > minuteOf(cup.startAt) + cup.minutes) return { label: '晚到归轮', tone: 'warn' as const }
  return { label: '有效', tone: 'good' as const }
}
function setMinute(event: Event) {
  error.value = workspace.setNow(Number((event.target as HTMLInputElement).value))
}
function jump(minutes: number) {
  error.value = workspace.setNow(now.value + minutes)
}
function submitCup() {
  error.value = workspace.addCup({
    branch: cupBranch.value,
    position: cupPosition.value,
    ml: Number(cupMl.value),
    minutes: Number(cupMinutes.value),
    startAt: cupStart.value,
    enteredAt: cupEntered.value || nowLabel.value,
  })
  if (!error.value) cupMl.value = ''
}
function move(branch: string) {
  error.value = workspace.movePipe(round.value, branch)
}
function open(branch: string) {
  error.value = workspace.openValve(round.value, branch)
}
function undoOpen() {
  error.value = workspace.undoOpen(round.value)
}
function issue() {
  const snap = decision.value
  error.value = workspace.issueTicket(round.value, note.value, {
    recommendation: snap.recommendation.branch,
    pipeAt: snap.pipeAt,
    opened: snap.opened || snap.plannedOpen,
  })
}
function exportTicket() {
  if (ticket.value) exportFlushTicket(ticket.value, round.value)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="按同轮首尾降幅定冲哪条，核对管在哪条、实开哪条阀；铃响前留出五分钟搬管。">
      <StatusPill :tone="left > 0 ? 'neutral' : 'warn'">{{ nowLabel }} · {{ left > 0 ? `距铃响 ${left} 分钟` : `铃响已过 ${-left} 分钟` }}</StatusPill>
    </SectionHead>

    <section class="handoff-board" aria-label="交接核对">
      <article class="handoff-card" data-testid="recommendation">
        <span class="card-label">建议冲哪条</span>
        <strong>{{ decision.recommendation.waiting ? '待首尾杯' : decision.recommendation.branch }}</strong>
        <p>{{ decision.recommendation.text }}</p>
        <StatusPill :tone="decision.recommendation.waiting ? 'neutral' : 'good'">{{ decision.recommendation.waiting ? '未定' : '最大降幅' }}</StatusPill>
      </article>
      <article class="handoff-card" data-testid="pipe">
        <span class="card-label">管在哪条</span>
        <strong>{{ pipeAt || '未登记' }}</strong>
        <p v-if="pipeAt && !decision.recommendation.waiting">
          {{ pipeAt === decision.recommendation.branch ? '与建议一致' : (opened ? '与现建议不同，已开阀' : (pendingRedirect ? (decision.redirectFeasible ? '与建议不同，改派来得及' : '与建议不同，改派赶不上') : '与建议不同，已过开阀时刻')) }}
        </p>
        <p v-else-if="pipeAt">{{ pipeAt === decision.recommendation.branch ? '与建议一致' : '与建议不同' }}</p>
        <div v-else class="card-actions">
          <AppButton v-for="branch in ['甲支路', '乙支路']" :key="branch" class="small-button" :disabled="app.state.role === 'reader'" @click="move(branch)">搬到{{ branch }}</AppButton>
        </div>
        <StatusPill :tone="pipeAt ? (pipeAt === decision.recommendation.branch ? 'good' : 'warn') : 'neutral'">{{ pipeAt ? '已落管' : '待落管' }}</StatusPill>
      </article>
      <article class="handoff-card" data-testid="opened">
        <span class="card-label">实际开了哪条阀</span>
        <strong>{{ opened || '未开阀' }}</strong>
        <p v-if="opened && !decision.recommendation.waiting && opened !== decision.recommendation.branch">与现建议 {{ decision.recommendation.branch }} 不同，三项分别留存。</p>
        <p v-else-if="opened">登记于 {{ roundState?.openedAt }}。</p>
        <p v-else-if="decision.recommendation.waiting">首尾杯未齐，暂不登记开阀。</p>
        <p v-else>{{ left > 0 ? '铃响前决定；预览将开 ' + decision.plannedOpen + '。' : '铃已响；按下述登记实开阀：' + decision.plannedOpen + '。' }}</p>
        <div v-if="!opened" class="card-actions">
          <AppButton v-for="branch in ['甲支路', '乙支路']" :key="branch" class="small-button" :disabled="app.state.role !== 'reviewer' || decision.recommendation.waiting" @click="open(branch)">开了{{ branch }}</AppButton>
        </div>
        <div v-else class="card-actions">
          <AppButton class="small-button" :disabled="app.state.role !== 'reviewer' || !!ticket" @click="undoOpen">撤销开阀登记</AppButton>
        </div>
        <StatusPill :tone="opened ? (opened === decision.recommendation.branch ? 'good' : 'warn') : 'neutral'">{{ opened ? '已登记' : '待登记' }}</StatusPill>
      </article>
    </section>

    <p class="resume-note">
      <strong>交接中断后恢复：</strong>刷新会按浏览器存储还原建议「{{ decision.recommendation.waiting ? '待定' : decision.recommendation.branch }}」、落管「{{ pipeAt || '未登记' }}」、实开阀「{{ opened || '未开' }}」。三项分开记录，晚到的尾杯只更新建议，不改写落管和已开阀。
    </p>

    <div class="work-grid">
      <div class="result-stack">
        <section class="panel">
          <div class="actions panel-title">
            <h2>本轮时钟</h2>
            <StatusPill :tone="left > 0 ? 'neutral' : 'warn'">{{ left > 0 ? `距铃响 ${left} 分钟` : `铃响已过 ${-left} 分钟` }}</StatusPill>
            <StatusPill :tone="view.tossed.length ? 'warn' : 'neutral'">作废 {{ view.tossed.length }} 杯</StatusPill>
          </div>
          <div class="clock-row">
            <output class="clock-face" data-testid="now">{{ nowLabel }}</output>
            <input type="range" min="540" max="590" step="1" :value="now" aria-label="本轮时钟" @input="setMinute" />
          </div>
          <div class="actions clock-actions">
            <AppButton class="small-button" :disabled="app.state.role === 'reader'" @click="jump(-1)">早 1 分钟</AppButton>
            <AppButton class="small-button" :disabled="app.state.role === 'reader'" @click="jump(1)">晚 1 分钟</AppButton>
            <small>铃响 {{ flushSettings.bellAt }} 开阀 · 调压 {{ flushSettings.regulateAt }} · 搬管 {{ flushSettings.carryMin }} 分钟</small>
          </div>
          <p :class="['callout', decision.statusKey === 'cannot-redirect' || decision.statusKey === 'opened-mismatch' ? 'warn' : '']">
            <strong>{{ decision.status }}</strong>：{{ decision.detail }}
          </p>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        </section>

        <section class="panel">
          <div class="actions panel-title">
            <h2>量杯记录 · {{ roundLabel(round) }} 轮</h2>
            <StatusPill :tone="view.complete ? 'good' : 'warn'">{{ view.complete ? '首尾已齐' : `缺 ${view.missing.join('、')} 尾杯` }}</StatusPill>
          </div>
          <p class="hint-line">晚到的记录按采样开始时间归轮；采样窗口跨过 {{ flushSettings.regulateAt }} 调压时刻的那杯作废。</p>
          <div class="table-scroll">
            <table aria-label="量杯记录">
              <thead><tr><th scope="col">支路</th><th scope="col">杯位</th><th scope="col">读数</th><th scope="col">时长</th><th scope="col">采样开始</th><th scope="col">录入</th><th scope="col">状态</th></tr></thead>
              <tbody>
                <tr v-for="cup in cups" :key="cup.id">
                  <th scope="row">{{ cup.branch }}</th>
                  <td>{{ cup.position === 'head' ? '首杯' : '尾杯' }}</td>
                  <td>{{ cup.ml }} mL</td>
                  <td>{{ cup.minutes }} 分钟</td>
                  <td>{{ cup.startAt }}</td>
                  <td>{{ cup.enteredAt }}</td>
                  <td><StatusPill :tone="cupState(cup).tone">{{ cupState(cup).label }}</StatusPill></td>
                </tr>
              </tbody>
            </table>
          </div>
          <form v-if="app.state.role === 'operator'" class="cup-form" novalidate @submit.prevent="submitCup">
            <label class="field"><span>支路</span><select v-model="cupBranch" name="branch"><option>甲支路</option><option>乙支路</option></select></label>
            <label class="field"><span>杯位</span><select v-model="cupPosition" name="position"><option value="head">首杯</option><option value="tail">尾杯</option></select></label>
            <label class="field"><span>读数<small>mL</small></span><input v-model="cupMl" name="ml" type="number" min="0" /></label>
            <label class="field"><span>时长<small>分钟</small></span><input v-model="cupMinutes" name="minutes" type="number" min="1" max="60" /></label>
            <label class="field"><span>采样开始</span><input v-model="cupStart" name="startAt" type="time" /></label>
            <label class="field"><span>录入时刻<small>留空取当前</small></span><input v-model="cupEntered" name="enteredAt" type="time" /></label>
            <AppButton primary type="submit">记录量杯</AppButton>
          </form>
          <p v-else-if="app.state.role === 'reader'">访客仅可查看。切换录入员登记量杯。</p>
        </section>
      </div>

      <div class="result-stack">
        <section class="panel" data-testid="threshold">
          <div class="actions panel-title">
            <h2>{{ decision.overtake?.branch ?? '乙支路' }}尾杯改选线</h2>
            <StatusPill :tone="decision.overtake ? 'warn' : 'neutral'">{{ decision.overtake ? '尾杯未到' : (view.flows['乙支路']?.tail !== undefined ? '两路已齐' : '待首杯') }}</StatusPill>
          </div>
          <template v-if="decision.overtake">
            <p class="threshold-value">低于 <strong>{{ decision.overtake.equalMl.toFixed(1) }} mL</strong> 会改选{{ decision.overtake.branch }}</p>
            <p>{{ decision.overtake.detail }}</p>
            <p class="muted">{{ decision.overtake.text }}</p>
          </template>
          <p v-else-if="view.flows['乙支路']?.tail !== undefined">乙尾杯已到，两路首尾已齐，直接按最大降幅选择；已无改选悬念。</p>
          <p v-else-if="view.flows['乙支路']?.head === undefined">乙首杯未齐，没有除数，暂无法换算改选线。</p>
          <p v-else>甲支路尚无降幅可比，改选线暂不成立。</p>
        </section>

        <section class="panel">
          <div class="actions panel-title">
            <h2>备管与改派</h2>
            <StatusPill :tone="carry.feasible ? 'good' : 'warn'">{{ carry.feasible ? '来得及' : '赶不上' }}</StatusPill>
          </div>
          <p data-testid="advice">{{ advice.text }}</p>
          <p class="muted">改派最晚须在 {{ redirectDeadline }} 开始搬管；晚于此点才发现另一支路反超，只能开现位支路。</p>
          <div class="branch-table">
            <div v-for="row in view.rows" :key="row.branch" class="branch-row">
              <span>{{ row.branch }}</span>
              <span class="track" aria-hidden="true"><span class="track-fill" :style="{ width: Math.min(100, row.change * 100 / 0.6 * 1) + '%' }" /></span>
              <output>{{ (row.change * 100).toFixed(1) }}%</output>
            </div>
          </div>
          <p v-for="row in view.rows" :key="row.branch + '-flow'" class="flow-line">
            {{ row.branch }}：首 {{ row.head.toFixed(2) }} → 尾 {{ row.tail.toFixed(2) }} L/h，降幅 {{ (row.change * 100).toFixed(1) }}%
          </p>
          <p v-if="decision.canRedirect" :class="['callout', decision.redirectFeasible ? '' : 'warn']">
            {{ decision.redirectFeasible
              ? `管在${pipeAt}，现在发现${decision.recommendation.branch}反超，距铃响 ${Math.max(left, 0)} 分钟，改派来得及。`
              : `管在${pipeAt}，现在发现${decision.recommendation.branch}反超，距铃响只剩 ${Math.max(left, 0)} 分钟，改派赶不上，只能开${decision.plannedOpen}。` }}
          </p>
        </section>

        <section class="panel">
          <div class="actions panel-title">
            <h2>冲洗交接单</h2>
            <StatusPill :tone="ticket ? 'good' : 'neutral'">{{ ticket ? '已签发' : '待签发' }}</StatusPill>
          </div>
          <p v-if="ticket" class="signed-note">
            {{ ticket.note }}<br />
            <small>{{ rowTime(ticket.at) }} · 建议 {{ ticket.recommended }} · 管 {{ ticket.pipeAt }} · 开阀 {{ ticket.opened }}</small>
          </p>
          <template v-else>
            <label class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" placeholder="写清建议支路、落管位置与开阀安排。" /></label>
            <div class="actions action-row">
              <AppButton primary :disabled="app.state.role !== 'reviewer' || decision.recommendation.waiting" @click="issue">{{ meta.handoff }}</AppButton>
              <small v-if="decision.recommendation.waiting">首尾杯未齐，暂不能签发。</small>
            </div>
            <p v-if="app.state.role !== 'reviewer'">请切换到复核员签发。</p>
          </template>
          <div class="actions action-row">
            <AppButton :disabled="!ticket || app.state.role === 'reader'" @click="exportTicket">导出凭证</AppButton>
            <small v-if="ticket">凭证记录建议、落管、实开阀三项。</small>
          </div>
        </section>
      </div>
    </div>
  </main>
</template>
