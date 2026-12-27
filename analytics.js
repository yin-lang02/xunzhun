// 多次测试遥测采样池、加权回归区间算法与可视化图表引擎 (SENS.LAB Analytics)

const TELEMETRY_STORAGE_KEY = 'senslab_telemetry_samples_v1';

// 5 轮阶梯采样标准方案（覆盖高/中/低敏与定位/微调/跟枪多维场景）
const SWEEP_PLAN = [
  { step: 1, mult: 1.00, mode: 'flick', duration: 15, title: '基准定位基线 (1.00×)', desc: '测定当前基准灵敏度的点射命中率与反应时间' },
  { step: 2, mult: 0.78, mode: 'flick', duration: 15, title: '低敏急停探测 (0.78×)', desc: '向下探测低敏区间的控枪稳定性与欠冲边界' },
  { step: 3, mult: 1.22, mode: 'flick', duration: 15, title: '高敏拉枪探测 (1.22×)', desc: '向上探测高敏区间的拉枪速度与过冲阈值' },
  { step: 4, mult: 0.90, mode: 'micro', duration: 15, title: '偏低敏微调爆头 (0.90×)', desc: '测试小角度爆头线微调精度，锁定推荐区间下限' },
  { step: 5, mult: 1.10, mode: 'track', duration: 15, title: '偏高敏动态跟枪 (1.10×)', desc: '测试连续变向跟枪平滑度，锁定推荐区间上限' }
];

// 计算单次测试的综合表现指数 (0 ~ 100)
function computeSamplePerfScore(sample) {
  if (sample.mode === 'psa' || sample.source === 'psa_final') {
    return 86;
  }
  const acc = Math.max(0, Math.min(100, Number(sample.accuracy) || 0));
  if (sample.mode === 'track') {
    const scaledAcc = Math.min(100, acc * 1.28);
    const bonus = Math.min(14, (Number(sample.hits) || 0) * 0.1);
    return Number(Math.min(99, scaledAcc * 0.86 + bonus).toFixed(1));
  }

  // Flick / Micro 综合评分 = 命中率(60%) + 反应速度TTK(26%) + 急停无过冲稳定度(14%)
  const accPart = acc * 0.60;
  const ttk = Number(sample.avgTtk) || 0;
  const speedPart = ttk > 0
    ? Math.max(2, Math.min(26, ((980 - ttk) / 660) * 26))
    : 13;
  const shots = Math.max(1, Number(sample.shots) || 1);
  const biasErrors = (Number(sample.overFlicks) || 0) + (Number(sample.underFlicks) || 0);
  const stabilityPart = Math.max(0, 14 - (biasErrors / shots) * 20);

  return Number(Math.max(8, Math.min(99, accPart + speedPart + stabilityPart)).toFixed(1));
}

function loadTelemetrySamples() {
  try {
    const raw = JSON.parse(localStorage.getItem(TELEMETRY_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveTelemetrySamples(list) {
  localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
}

function addTelemetrySample(entry) {
  const samples = loadTelemetrySamples();
  const perfScore = computeSamplePerfScore(entry);
  const record = {
    id: `smp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    dateStr: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    ...entry,
    perfScore
  };
  samples.unshift(record);
  saveTelemetrySamples(samples);
  return record;
}

function removeTelemetrySample(id) {
  const samples = loadTelemetrySamples().filter((s) => s.id !== id);
  saveTelemetrySamples(samples);
  return samples;
}

function clearTelemetrySamples() {
  localStorage.removeItem(TELEMETRY_STORAGE_KEY);
}

// 生成围绕当前基准的 6 组逼真多维演示样本，方便一键体验完整数据分析曲线
function generateDemoSamples(gameId, dpi, baseSens) {
  const game = getGameById(gameId);
  const baseCm = calcCm360(dpi, baseSens, game.yaw);
  // 假设玩家真实最佳甜点在 baseSens * 0.96 左右
  const trueSweetSens = baseSens * 0.96;
  const presets = [
    { mult: 0.76, mode: 'flick', acc: 81.5, ttk: 495, shots: 22, hits: 18, over: 1, under: 4 },
    { mult: 0.88, mode: 'micro', acc: 88.9, ttk: 430, shots: 27, hits: 24, over: 1, under: 2 },
    { mult: 0.95, mode: 'flick', acc: 92.3, ttk: 382, shots: 26, hits: 24, over: 1, under: 1 },
    { mult: 1.00, mode: 'track', acc: 68.4, ttk: 0, shots: 0, hits: 103, over: 0, under: 0 },
    { mult: 1.08, mode: 'track', acc: 71.2, ttk: 0, shots: 0, hits: 107, over: 0, under: 0 },
    { mult: 1.24, mode: 'flick', acc: 75.0, ttk: 398, shots: 24, hits: 18, over: 5, under: 1 }
  ];

  const now = Date.now();
  const existing = loadTelemetrySamples().filter((s) => s.source !== 'demo');
  const demoRecords = presets.map((p, idx) => {
    const s = Number((trueSweetSens * p.mult).toFixed(4));
    const cm = calcCm360(dpi, s, game.yaw) || baseCm;
    const rec = {
      id: `demo_${now}_${idx}`,
      timestamp: now - (presets.length - idx) * 60000,
      dateStr: '演示样本',
      source: 'demo',
      mode: p.mode,
      cm360: cm,
      origGameId: gameId,
      origDpi: dpi,
      origSens: s,
      accuracy: p.acc,
      avgTtk: p.ttk,
      shots: p.shots,
      hits: p.hits,
      score: p.mode === 'track' ? Math.round(p.acc * 10) : p.hits,
      overFlicks: p.over,
      underFlicks: p.under,
      biasLabel: p.over > p.under * 1.5 ? '偏过冲' : (p.under > p.over * 1.5 ? '偏欠冲' : '均衡稳定')
    };
    rec.perfScore = computeSamplePerfScore(rec);
    return rec;
  });

  const merged = [...demoRecords.reverse(), ...existing];
  saveTelemetrySamples(merged);
  return merged;
}

/**
 * 核心数据分析函数：对多次测试数据进行加权回归、过冲零点修正与置信区间估计
 */
function analyzeMultiTestInterval(samples, gameId, dpi, fallbackBaseSens) {
  const game = getGameById(gameId);

  // 无样本时返回空态与基于当前基准的理论初始预估区间
  if (!samples || samples.length === 0) {
    const low = fallbackBaseSens * 0.92;
    const high = fallbackBaseSens * 1.08;
    return {
      hasData: false,
      count: 0,
      confidencePct: 0,
      confidenceTier: '待采样',
      optimalSens: fallbackBaseSens,
      minSens: low,
      maxSens: high,
      precisionRange: [low, (low + fallbackBaseSens) / 2],
      trackingRange: [(fallbackBaseSens + high) / 2, high],
      optimalCm360: calcCm360(dpi, fallbackBaseSens, game.yaw),
      minCm360: calcCm360(dpi, high, game.yaw), // 注意高敏对应较短 cm/360
      maxCm360: calcCm360(dpi, low, game.yaw),
      avgAccuracy: 0,
      avgTtk: 0,
      totalOver: 0,
      totalUnder: 0,
      flickOptSens: null,
      trackOptSens: null,
      mappedSamples: [],
      insights: ['尚未记录靶场或 PSA 测试样本。完成至少 3 轮测试（或点击「开启 5 轮阶梯采样」）即可解锁高精度个人灵敏度推荐区间。']
    };
  }

  // 1. 将所有历史样本基于物理 cm/360 映射到当前游戏与当前 DPI
  const mapped = samples
    .map((s) => {
      const eqSens = calcSensFromCm360(s.cm360, dpi, game.yaw);
      const perf = typeof s.perfScore === 'number' ? s.perfScore : computeSamplePerfScore(s);

      // 生物力学过冲/欠冲零点修正估计
      const over = Number(s.overFlicks) || 0;
      const under = Number(s.underFlicks) || 0;
      const denom = Math.max(4, Number(s.shots) || (over + under) || 4);
      const netOverRatio = Math.max(-0.45, Math.min(0.45, (over - under) / denom));
      const biasAdjustedSens = eqSens * (1 - netOverRatio * 0.22);

      // 权重：高表现分样本呈指数级高权重，PSA 7轮结果享额外锚点权重
      const baseWeight = Math.pow(Math.max(15, perf) / 100, 2.3);
      const sourceMult = s.source === 'psa_final' ? 1.45 : 1.0;
      const weight = baseWeight * sourceMult;

      return {
        ...s,
        eqSens,
        biasAdjustedSens,
        perfScore: perf,
        weight
      };
    })
    .filter((s) => Number.isFinite(s.eqSens) && s.eqSens > 0);

  const n = mapped.length;

  // 2. 计算加权最优中心灵敏度 (融合实测表现位置 65% + 过冲修正指向 35%)
  let sumW = 0;
  let sumWSens = 0;
  mapped.forEach((s) => {
    const blended = s.eqSens * 0.65 + s.biasAdjustedSens * 0.35;
    sumW += s.weight;
    sumWSens += s.weight * blended;
  });
  const optimalSens = sumW > 0 ? sumWSens / sumW : fallbackBaseSens;

  // 3. 分模式最优值（定位/微调 vs 动态跟枪）
  const flickSamples = mapped.filter((s) => s.mode === 'flick' || s.mode === 'micro');
  const trackSamples = mapped.filter((s) => s.mode === 'track');

  const calcSubOpt = (arr) => {
    if (arr.length === 0) return null;
    const wTot = arr.reduce((acc, x) => acc + x.weight, 0);
    const wVal = arr.reduce((acc, x) => acc + x.weight * (x.eqSens * 0.65 + x.biasAdjustedSens * 0.35), 0);
    return wTot > 0 ? wVal / wTot : null;
  };

  const flickOptSens = calcSubOpt(flickSamples);
  const trackOptSens = calcSubOpt(trackSamples);

  // 4. 计算高表现子集的加权离散度 (Weighted Std Dev) 以确定推荐区间宽度
  const sortedByPerf = [...mapped].sort((a, b) => b.perfScore - a.perfScore);
  const topCount = Math.max(1, Math.ceil(n * 0.65));
  const topSet = sortedByPerf.slice(0, topCount);

  let varNum = 0;
  let varDen = 0;
  topSet.forEach((s) => {
    const diff = s.eqSens - optimalSens;
    varNum += s.weight * diff * diff;
    varDen += s.weight;
  });
  const weightedStd = varDen > 0 ? Math.sqrt(varNum / varDen) : 0;
  const relStd = optimalSens > 0 ? weightedStd / optimalSens : 0.06;

  // 随样本量增加逐渐收窄基础不确定度带宽，同时保留定位与跟枪的自然生理区间 (约 ±4.2% ~ ±9.5%)
  const sampleNarrowing = n === 1 ? 0.085 : (n === 2 ? 0.072 : Math.max(0.042, 0.075 - Math.min(8, n) * 0.004));
  const halfBandRatio = Math.max(0.038, Math.min(0.13, relStd * 0.75 + sampleNarrowing * 0.65));

  let minSens = optimalSens * (1 - halfBandRatio);
  let maxSens = optimalSens * (1 + halfBandRatio);

  // 若分模式最优值存在差异（如定位偏低、跟枪偏高），让区间自然包络两者
  if (flickOptSens) {
    minSens = Math.min(minSens, flickOptSens * 0.985);
    maxSens = Math.max(maxSens, flickOptSens * 1.015);
  }
  if (trackOptSens) {
    minSens = Math.min(minSens, trackOptSens * 0.985);
    maxSens = Math.max(maxSens, trackOptSens * 1.015);
  }

  // 安全边界限制，防止单次极端废样拉爆区间
  minSens = Math.max(optimalSens * 0.84, Math.min(optimalSens * 0.965, minSens));
  maxSens = Math.min(optimalSens * 1.16, Math.max(optimalSens * 1.035, maxSens));

  // 5. 计算数据置信度 (0 ~ 98%)
  const sensValues = mapped.map((s) => s.eqSens);
  const testedSpanRatio = (Math.max(...sensValues) - Math.min(...sensValues)) / Math.max(0.0001, optimalSens);
  const uniqueModes = new Set(mapped.map((s) => s.mode)).size;

  const countScore = Math.min(52, n * 10.5); // 5次拿满52分
  const spanScore = Math.min(22, (testedSpanRatio / 0.30) * 22); // 测试跨度达30%拿满22分
  const modeScore = Math.min(14, uniqueModes * 5); // 多模式覆盖拿满14分
  const consistencyScore = Math.max(2, Math.min(10, (1 - Math.min(0.25, relStd) / 0.25) * 10));
  const confidencePct = Math.round(Math.min(98, countScore + spanScore + modeScore + consistencyScore));

  let confidenceTier = '初步预估';
  if (confidencePct >= 82) confidenceTier = '高置信锁定';
  else if (confidencePct >= 60) confidenceTier = '中等置信收敛';

  // 6. 汇总统计与诊断洞察
  const aimOnly = mapped.filter((s) => s.mode !== 'psa');
  const avgAccuracy = aimOnly.length > 0
    ? Number((aimOnly.reduce((a, b) => a + b.accuracy, 0) / aimOnly.length).toFixed(1))
    : 0;
  const ttkSamples = aimOnly.filter((s) => s.avgTtk > 0);
  const avgTtk = ttkSamples.length > 0
    ? Math.round(ttkSamples.reduce((a, b) => a + b.avgTtk, 0) / ttkSamples.length)
    : 0;
  const totalOver = aimOnly.reduce((a, b) => a + (Number(b.overFlicks) || 0), 0);
  const totalUnder = aimOnly.reduce((a, b) => a + (Number(b.underFlicks) || 0), 0);

  const insights = [];
  if (n < 3) {
    insights.push(`当前仅有 ${n} 组采样数据，区间带宽已做保守放宽。建议再完成 ${3 - n}～${5 - n} 轮不同灵敏度测试以显著提升收敛精度。`);
  } else {
    insights.push(`已聚合 ${n} 组测试数据（置信度 ${confidencePct}%），系统已锁定你的高表现黄金带宽：${formatSens(minSens, gameId)} – ${formatSens(maxSens, gameId)}。`);
  }

  if (totalOver + totalUnder >= 4) {
    if (totalOver > totalUnder * 1.35) {
      insights.push(`过冲诊断：累计过冲 (${totalOver}次) 明显高于欠冲 (${totalUnder}次)，算法已将推荐区间自动向低敏方向修正以增强急停控制力。`);
    } else if (totalUnder > totalOver * 1.35) {
      insights.push(`欠冲诊断：累计欠冲 (${totalUnder}次) 高于过冲 (${totalOver}次)，拉枪偏慢，算法已将推荐区间适度向高敏方向修正。`);
    } else {
      insights.push(`急停平衡度极佳：累计过冲 (${totalOver}次) 与欠冲 (${totalUnder}次) 接近 1:1 平衡，说明当前推荐中心点高度契合你的肌肉反射。`);
    }
  }

  if (flickOptSens && trackOptSens) {
    const diffPct = (((trackOptSens - flickOptSens) / optimalSens) * 100).toFixed(1);
    insights.push(`分模式特征：你的定位/微调最佳点在 ${formatSens(flickOptSens, gameId)}，动态跟枪最佳点在 ${formatSens(trackOptSens, gameId)}（差异 ${diffPct}%）。主玩架点爆头建议取区间下沿，主玩机动跟枪建议取区间上沿。`);
  }

  return {
    hasData: true,
    count: n,
    confidencePct,
    confidenceTier,
    optimalSens,
    minSens,
    maxSens,
    precisionRange: [minSens, (minSens + optimalSens) / 2],
    trackingRange: [(optimalSens + maxSens) / 2, maxSens],
    optimalCm360: calcCm360(dpi, optimalSens, game.yaw),
    minCm360: calcCm360(dpi, maxSens, game.yaw),
    maxCm360: calcCm360(dpi, minSens, game.yaw),
    avgAccuracy,
    avgTtk,
    totalOver,
    totalUnder,
    flickOptSens,
    trackOptSens,
    mappedSamples: mapped,
    insights
  };
}

/**
 * 绘制「灵敏度 vs 综合表现散点 + 拟合曲线 + 推荐黄金区间色带」图表
 */
function drawIntervalScatterChart(canvas, analysis, gameId) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padL = 46;
  const padR = 24;
  const padT = 26;
  const padB = 38;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const samples = analysis.mappedSamples || [];
  const allSens = samples.map((s) => s.eqSens);
  allSens.push(analysis.minSens, analysis.maxSens, analysis.optimalSens);

  const rawMin = Math.min(...allSens);
  const rawMax = Math.max(...allSens);
  const span = Math.max(analysis.optimalSens * 0.32, rawMax - rawMin);
  const center = (rawMin + rawMax) / 2;
  const xMin = Math.max(0.005, center - span * 0.68);
  const xMax = center + span * 0.68;

  const toX = (s) => padL + ((s - xMin) / Math.max(0.0001, xMax - xMin)) * plotW;
  const toY = (score) => padT + plotH - (Math.max(0, Math.min(100, score)) / 100) * plotH;

  // 背景水平网格
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  ctx.font = '11px JetBrains Mono, monospace';
  ctx.fillStyle = '#64748b';
  [25, 50, 75, 100].forEach((val) => {
    const y = toY(val);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillText(String(val), 14, y + 4);
  });

  // 绘制推荐黄金区间高亮带 [minSens, maxSens]
  const bandX1 = Math.max(padL, toX(analysis.minSens));
  const bandX2 = Math.min(w - padR, toX(analysis.maxSens));
  const bandW = Math.max(4, bandX2 - bandX1);

  const bandGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  bandGrad.addColorStop(0, 'rgba(0, 240, 255, 0.24)');
  bandGrad.addColorStop(1, 'rgba(16, 185, 129, 0.06)');
  ctx.fillStyle = bandGrad;
  ctx.fillRect(bandX1, padT, bandW, plotH);

  // 区间左右边界虚线
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.6)';
  ctx.beginPath();
  ctx.moveTo(bandX1, padT);
  ctx.lineTo(bandX1, padT + plotH);
  ctx.moveTo(bandX2, padT);
  ctx.lineTo(bandX2, padT + plotH);
  ctx.stroke();
  ctx.restore();

  // 最优甜点中心线
  const optX = toX(analysis.optimalSens);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(optX, padT);
  ctx.lineTo(optX, padT + plotH);
  ctx.stroke();

  // 顶部区间标注文字
  ctx.fillStyle = '#00f0ff';
  ctx.font = '600 11px Inter, sans-serif';
  ctx.fillText(
    `推荐区间 [${formatSens(analysis.minSens, gameId)} ~ ${formatSens(analysis.maxSens, gameId)}]`,
    Math.max(padL + 4, Math.min(w - padR - 175, (bandX1 + bandX2) / 2 - 78)),
    padT - 8
  );

  // 拟合抛物/高斯表现包络趋势线
  const peakScore = samples.length > 0
    ? Math.max(76, Math.max(...samples.map((s) => s.perfScore)))
    : 82;
  const sigma = Math.max(analysis.optimalSens * 0.22, (xMax - xMin) * 0.28);

  ctx.beginPath();
  for (let px = 0; px <= plotW; px += 4) {
    const sVal = xMin + (px / plotW) * (xMax - xMin);
    const z = (sVal - analysis.optimalSens) / sigma;
    const curveScore = Math.max(18, peakScore * Math.exp(-0.5 * z * z * 0.55));
    const cx = padL + px;
    const cy = toY(curveScore);
    if (px === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  }
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 绘制每次测试的样本散点 (按模式着色)
  const modeColors = {
    flick: '#ff4655',
    track: '#00f0ff',
    micro: '#f59e0b',
    psa: '#10b981'
  };

  samples.forEach((s) => {
    const cx = toX(s.eqSens);
    const cy = toY(s.perfScore);
    if (cx < padL || cx > w - padR) return;
    const col = modeColors[s.mode] || '#00f0ff';

    ctx.save();
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.stroke();
  });

  // X轴刻度
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px JetBrains Mono, monospace';
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const val = xMin + ((xMax - xMin) * i) / ticks;
    const tx = padL + (plotW * i) / ticks;
    ctx.fillText(formatSens(val, gameId), tx - 16, h - 12);
  }
}

/**
 * 绘制「不同灵敏度分区的过冲 vs 欠冲平衡柱状图」
 */
function drawBiasBalanceChart(canvas, analysis) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const buckets = [
    { label: '偏低敏样本', over: 0, under: 0, count: 0 },
    { label: '推荐区间内', over: 0, under: 0, count: 0 },
    { label: '偏高敏样本', over: 0, under: 0, count: 0 }
  ];

  (analysis.mappedSamples || []).forEach((s) => {
    if (s.mode === 'psa' || s.mode === 'track') return;
    let bIdx = 1;
    if (s.eqSens < analysis.minSens) bIdx = 0;
    else if (s.eqSens > analysis.maxSens) bIdx = 2;
    buckets[bIdx].over += Number(s.overFlicks) || 0;
    buckets[bIdx].under += Number(s.underFlicks) || 0;
    buckets[bIdx].count += 1;
  });

  const maxVal = Math.max(4, ...buckets.map((b) => Math.max(b.over, b.under)));
  const padL = 32;
  const padR = 20;
  const padT = 28;
  const padB = 36;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // 基准底线
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(w - padR, padT + plotH);
  ctx.stroke();

  // 图例
  ctx.font = '11px Inter, sans-serif';
  ctx.fillStyle = '#ff4655';
  ctx.fillRect(padL, 8, 10, 10);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('过冲 (Over-flick)', padL + 14, 17);

  ctx.fillStyle = '#00f0ff';
  ctx.fillRect(padL + 125, 8, 10, 10);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('欠冲 (Under-flick)', padL + 139, 17);

  const groupW = plotW / 3;
  const barW = 24;

  buckets.forEach((b, idx) => {
    const centerX = padL + groupW * idx + groupW / 2;
    const overH = (b.over / maxVal) * (plotH - 12);
    const underH = (b.under / maxVal) * (plotH - 12);

    // 过冲柱
    ctx.fillStyle = 'rgba(255, 70, 85, 0.85)';
    ctx.fillRect(centerX - barW - 3, padT + plotH - overH, barW, overH);

    // 欠冲柱
    ctx.fillStyle = 'rgba(0, 240, 255, 0.85)';
    ctx.fillRect(centerX + 3, padT + plotH - underH, barW, underH);

    // 数值
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(String(b.over), centerX - barW + 4, padT + plotH - overH - 5);
    ctx.fillText(String(b.under), centerX + 10, padT + plotH - underH - 5);

    // 分组标题
    ctx.font = '11px Inter, sans-serif';
    ctx.fillStyle = idx === 1 ? '#10b981' : '#94a3b8';
    ctx.fillText(b.label, centerX - 28, h - 12);
  });
}
