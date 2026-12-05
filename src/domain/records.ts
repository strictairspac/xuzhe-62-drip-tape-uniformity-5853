import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {
    "key": "ml",
    "label": "集水读数",
    "type": "number",
    "min": 0,
    "max": 5000,
    "step": 1,
    "unit": "mL"
  },
  {
    "key": "minutes",
    "label": "采样时长",
    "type": "number",
    "min": 1,
    "max": 60,
    "step": 1,
    "unit": "分钟"
  },
  {
    "key": "distance",
    "label": "距支路入口",
    "type": "number",
    "min": 0,
    "max": 400,
    "step": 1,
    "unit": "m"
  }
]

export const seedRecords: Item[] = [
  {
    "id": "D01",
    "name": "甲线 A1",
    "group": "甲支路",
    "values": {
      "ml": 174,
      "minutes": 6,
      "distance": 2
    },
    "note": "近端"
  },
  {
    "id": "D02",
    "name": "甲线 A2",
    "group": "甲支路",
    "values": {
      "ml": 149,
      "minutes": 5,
      "distance": 12
    },
    "note": "第二测点"
  },
  {
    "id": "D03",
    "name": "甲线 A3",
    "group": "甲支路",
    "values": {
      "ml": 134,
      "minutes": 5,
      "distance": 25
    },
    "note": "滴嘴有沉积"
  },
  {
    "id": "D04",
    "name": "甲线 A4",
    "group": "甲支路",
    "values": {
      "ml": 110,
      "minutes": 5,
      "distance": 39
    },
    "note": "尾端"
  },
  {
    "id": "D05",
    "name": "乙线 B1",
    "group": "乙支路",
    "values": {
      "ml": 146,
      "minutes": 5,
      "distance": 3
    },
    "note": "近端"
  },
  {
    "id": "D06",
    "name": "乙线 B2",
    "group": "乙支路",
    "values": {
      "ml": 169,
      "minutes": 6,
      "distance": 16
    },
    "note": "干管出口后"
  },
  {
    "id": "D07",
    "name": "乙线 B3",
    "group": "乙支路",
    "values": {
      "ml": 133,
      "minutes": 5,
      "distance": 29
    },
    "note": "滴带平直"
  },
  {
    "id": "D08",
    "name": "乙线 B4",
    "group": "乙支路",
    "values": {
      "ml": 163,
      "minutes": 6,
      "distance": 45
    },
    "note": "尾端"
  }
]
