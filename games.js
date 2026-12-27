// 主流 FPS 游戏引擎参数与数学模型
const FPS_GAMES = [
  {
    id: 'valorant',
    name: 'Valorant (无畏契约)',
    shortName: 'Valorant',
    engine: 'Unreal Engine 4',
    yaw: 0.07,
    defaultSens: 0.35,
    fov: 103,
    proCmMin: 32,
    proCmMax: 65,
    consoleCmd: (s) => `灵敏度: ${s}`
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2 (CS2)',
    shortName: 'CS2',
    engine: 'Source 2',
    yaw: 0.022,
    defaultSens: 1.1,
    fov: 90,
    proCmMin: 35,
    proCmMax: 68,
    consoleCmd: (s) => `sensitivity ${s}`
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    shortName: 'Apex',
    engine: 'Source (Modified)',
    yaw: 0.022,
    defaultSens: 1.4,
    fov: 110,
    proCmMin: 25,
    proCmMax: 45,
    consoleCmd: (s) => `mouse_sensitivity "${s}"`
  },
  {
    id: 'ow2',
    name: 'Overwatch 2 (守望先锋2)',
    shortName: 'OW2',
    engine: 'Proprietary',
    yaw: 0.0066,
    defaultSens: 4.5,
    fov: 103,
    proCmMin: 24,
    proCmMax: 46,
    consoleCmd: (s) => `灵敏度: ${s}%`
  },
  {
    id: 'cod',
    name: 'COD / Warzone / 三角洲',
    shortName: 'COD / Delta',
    engine: 'IW / UE',
    yaw: 0.0066,
    defaultSens: 5.0,
    fov: 105,
    proCmMin: 24,
    proCmMax: 48,
    consoleCmd: (s) => `灵敏度: ${s}`
  },
  {
    id: 'r6',
    name: 'Rainbow Six Siege',
    shortName: 'R6 Siege',
    engine: 'AnvilNext',
    yaw: 0.00572957795,
    defaultSens: 6.0,
    fov: 90,
    proCmMin: 30,
    proCmMax: 58,
    consoleCmd: (s) => `MouseSensitivity=${s}`
  }
];

// 标准 PSA 7 轮收敛倍率表 (ioStux PSA Method)
const PSA_ROUNDS = [
  { round: 1, low: 0.50, high: 1.50, label: '粗粒度区间筛选 (±50%)' },
  { round: 2, low: 0.50, high: 1.50, label: '二次方向确认 (±50%)' },
  { round: 3, low: 0.60, high: 1.40, label: '中幅收缩范围 (±40%)' },
  { round: 4, low: 0.70, high: 1.30, label: '稳定手感收敛 (±30%)' },
  { round: 5, low: 0.80, high: 1.20, label: '精准区间微调 (±20%)' },
  { round: 6, low: 0.90, high: 1.10, label: '精细定位逼近 (±10%)' },
  { round: 7, low: 0.95, high: 1.05, label: '终极毫米级锁定 (±5%)' }
];

// 职业选手灵敏度基准参考
const PRO_BENCHMARKS = [
  { player: 'TenZ', gameId: 'valorant', dpi: 1600, sens: 0.22, role: '决斗 / 均衡爆发' },
  { player: 'aspas', gameId: 'valorant', dpi: 800, sens: 0.40, role: '决斗 / 中低敏控制' },
  { player: 'ZmjjKK (康康)', gameId: 'valorant', dpi: 1600, sens: 0.22, role: '狙击决斗 / 均衡拉枪' },
  { player: 'Demon1', gameId: 'valorant', dpi: 1600, sens: 0.10, role: '极低敏爆头线' },
  { player: 's1mple', gameId: 'cs2', dpi: 400, sens: 3.09, role: '高敏反应狙击' },
  { player: 'ZywOo', gameId: 'cs2', dpi: 400, sens: 2.00, role: '经典低敏全能' },
  { player: 'donk', gameId: 'cs2', dpi: 800, sens: 1.25, role: '突破手 / 中低敏' },
  { player: 'NiKo', gameId: 'cs2', dpi: 800, sens: 0.68, role: '极低敏手臂控枪' },
  { player: 'ImperialHal', gameId: 'apex', dpi: 400, sens: 2.00, role: '中低敏跟枪' },
  { player: 'iiTzTimmy', gameId: 'apex', dpi: 1800, sens: 1.10, role: '高敏身法手腕流' },
  { player: 'Faide', gameId: 'apex', dpi: 1600, sens: 1.65, role: '极高敏身法拉枪' },
  { player: 'Proper', gameId: 'ow2', dpi: 800, sens: 4.00, role: '均衡多英雄跟枪' },
  { player: 'LIP', gameId: 'ow2', dpi: 800, sens: 3.50, role: '精准即时命中' }
];

function getGameById(id) {
  return FPS_GAMES.find((g) => g.id === id) || FPS_GAMES[0];
}

function calcEdpi(dpi, sens) {
  return dpi * sens;
}

function calcCm360(dpi, sens, yaw) {
  if (!dpi || !sens || !yaw) return 0;
  return (360 / (dpi * sens * yaw)) * 2.54;
}

function calcSensFromCm360(cm360, dpi, yaw) {
  if (!cm360 || !dpi || !yaw) return 0;
  return (360 * 2.54) / (cm360 * dpi * yaw);
}

function convertSensitivity(fromGameId, fromSens, fromDpi, toGameId, toDpi) {
  const fromGame = getGameById(fromGameId);
  const toGame = getGameById(toGameId);
  const cm = calcCm360(fromDpi, fromSens, fromGame.yaw);
  return calcSensFromCm360(cm, toDpi, toGame.yaw);
}

function formatSens(val, gameId) {
  if (!Number.isFinite(val)) return '0.000';
  if (gameId === 'valorant') return val.toFixed(3);
  if (gameId === 'ow2' || gameId === 'cod' || gameId === 'r6') return val.toFixed(2);
  return val.toFixed(3);
}

function classifyAimStyle(cm360) {
  if (cm360 < 25) {
    return {
      label: '高敏手腕流',
      color: '#ff4655',
      desc: '依靠手腕快速小幅移动完成转向，身法与近距离拉枪极其灵活，但远距离微调需要极强的手指稳定性。'
    };
  }
  if (cm360 < 42) {
    return {
      label: '均衡混合流',
      color: '#00f0ff',
      desc: '兼顾手臂大范围转身与手腕微调，适配 Apex、OW2 及战术射击全场景，是泛用性最强的黄金区间。'
    };
  }
  if (cm360 <= 70) {
    return {
      label: '低敏手臂流',
      color: '#10b981',
      desc: '以手臂大范围拖拽控枪为主，容错率高、爆头线极稳，深受 Valorant 与 CS2 职业哥青睐。'
    };
  }
  return {
    label: '超低敏精密流',
    color: '#f59e0b',
    desc: '极高的微观瞄准精度，几乎不会因紧张而抖枪，但需要超大号鼠标垫（≥45cm）并习惯高频抬鼠。'
  };
}

// 将 cm/360 映射到光谱条百分比 (范围 10cm ~ 90cm)
function cmToSpectrumPercent(cm360) {
  const clamped = Math.max(10, Math.min(90, cm360));
  return ((clamped - 10) / 80) * 100;
}
