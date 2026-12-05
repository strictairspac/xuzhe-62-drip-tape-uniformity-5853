import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {
    "key": "goal",
    "label": "DU 目标",
    "type": "number",
    "min": 0,
    "max": 100,
    "step": 1,
    "unit": "%"
  },
  {
    "key": "threshold",
    "label": "滴头流量下限",
    "type": "number",
    "min": 0,
    "max": 8,
    "step": 0.05,
    "unit": "L/h"
  }
]

export const scenarios: Scenario[] = [
  {
    "name": "常规课间巡检",
    "description": "允许适度偏差，优先清查尾端。",
    "values": {
      "goal": 84,
      "threshold": 1.3
    }
  },
  {
    "name": "演示田复验",
    "description": "提高均匀度门槛并增加流量下限。",
    "values": {
      "goal": 94,
      "threshold": 1.55
    }
  },
  {
    "name": "低压供水摸底",
    "description": "按低压供水能力标记低值。",
    "values": {
      "goal": 75,
      "threshold": 0.8
    }
  }
]
