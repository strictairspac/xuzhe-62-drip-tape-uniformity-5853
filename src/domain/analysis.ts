import type { Item, Parameters, Result } from '../core/types'

function average(values: number[]) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0
}

function lowQuartile(values: number[]) {
  if (!values.length) return 0
  const weight = values.length / 4
  const sorted = [...values].sort((a, b) => a - b)
  const total = sorted.reduce((sum, value, index) => {
    const portion = Math.max(0, Math.min(1, weight - index))
    return sum + value * portion
  }, 0)
  return total / weight
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const goal = Number(parameters.goal)
  const threshold = Number(parameters.threshold)
  const samples = items.filter(item => Number(item.values.minutes) > 0).map(item => ({
    item,
    flow: Number(item.values.ml) / Number(item.values.minutes) * 0.06,
    distance: Number(item.values.distance),
  }))
  const flows = samples.map(sample => sample.flow)
  const mean = average(flows)
  const lowMean = lowQuartile(flows)
  const uniformity = mean > 0 ? lowMean / mean * 100 : 0
  const groups = new Map<string, number[]>()
  for (const sample of samples) {
    const name = sample.item.group
    const branchFlows = groups.get(name) ?? []
    branchFlows.push(sample.flow)
    groups.set(name, branchFlows)
  }
  const ranked = [...groups].map(([name, values]) => ({ name, flow: average(values) })).sort((a, b) => a.flow - b.flow)
  const weakest = ranked[0]
  const weakCount = samples.filter(sample => sample.flow < threshold).length
  const headline = !samples.length ? '等待有效的量杯测次' : !mean ? '未检出供水流量'
    : uniformity < goal ? '均匀度低于目标' : weakCount ? '均匀度达标，仍有低流量点' : '均匀度和流量达标'
  return {
    headline,
    summary: `最低四分之一的加权均值为 ${lowMean.toFixed(2)} L/h，DU 目标为 ${goal}%。支路均值柱图中的参考线用于对照单点流量下限。`,
    metrics: [
      { label: '低四分位均匀度', value: `${uniformity.toFixed(1)}%`, detail: `目标 ${goal}%` },
      { label: '平均流量', value: `${mean.toFixed(2)} L/h`, detail: `${flows.length} 个有效测点` },
      { label: '低于流量下限', value: `${weakCount} 处`, detail: `下限 ${threshold.toFixed(2)} L/h` },
      { label: '最低均值支路', value: weakest?.name ?? '待测', detail: weakest ? `${weakest.flow.toFixed(2)} L/h` : '等待读数' },
    ],
    findings: samples.sort((a, b) => a.flow - b.flow).map(({ item, flow, distance }) => ({
      id: item.id, title: item.name,
      detail: `${item.group} · 距入口 ${distance} m · ${Number(item.values.ml)} mL / ${Number(item.values.minutes)} 分钟`,
      value: `${flow.toFixed(2)} L/h`, tone: flow < threshold ? 'warn' : 'good',
    })),
    plot: {
      title: '支路平均流量', unit: 'L/h', variant: 'bars',
      marks: ranked.map(({ name, flow }) => ({ label: name, value: flow, limit: threshold })),
    },
  }
}
