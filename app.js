// SENS.LAB 分步引导式寻敏控制器：
// Step 1 选游戏与 DPI (自动给适中基准) -> Step 2 3D靶场实测感受 -> Step 3 选增大/减小/正好 -> Step 4 多轮回归推荐区间报告

(function () {
  // 不同类型游戏的适中起始物理转向距离 (cm/360°)：战术射击约 41cm，机动跟枪类约 34cm
  const MODERATE_CM360 = {
    valorant: 41.0,
    cs2: 42.0,
    r6: 40.0,
    apex: 34.0,
    ow2: 33.5,
    cod: 34.5
  };

  const state = {
    step: 1,                  // 1 | 2 | 3 | 4
    gameId: 'valorant',
    dpi: 800,
    duration: 20,
    currentSens: 0.400,
    scaleMode: 'auto',        // 'auto' | 'fine' | 'wide'
    freePractice: false,
    theaterMode: true,        // 默认进入第2步即铺满整个浏览器可视窗口
    autoFullscreen: localStorage.getItem('senslab_auto_fs') === '1',

    // 自适应二分调敏状态
    roundNumber: 1,
    lowerBound: null,         // 用户曾觉得“太慢”的最大灵敏度
    upperBound: null,         // 用户曾觉得“太快”的最小灵敏度
    autoStepRatio: 0.22,      // 初始智能调整步幅 ±22%
    lastSummary: null,
    sessionRounds: []         // 记录每一轮 { round, sens, cm360, summary, perfScore, userChoice }
  };

  const el = {
    brandHomeBtn: document.getElementById('brandHomeBtn'),
    wizardStepsBar: document.getElementById('wizardStepsBar'),
    topMetaText: document.getElementById('topMetaText'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    topExitFsBtn: document.getElementById('topExitFsBtn'),

    // Step 1
    gamePills: document.getElementById('gamePills'),
    dpiCards: document.getElementById('dpiCards'),
    dpiInput: document.getElementById('dpiInput'),
    startSensInput: document.getElementById('startSensInput'),
    startCmHint: document.getElementById('startCmHint'),
    durationPills: document.getElementById('durationPills'),
    goStep2Btn: document.getElementById('goStep2Btn'),

    // Step 2
    arenaRoundBadge: document.getElementById('arenaRoundBadge'),
    arenaCurrentSens: document.getElementById('arenaCurrentSens'),
    arenaFreeTag: document.getElementById('arenaFreeTag'),
    arenaModeToggle: document.getElementById('arenaModeToggle'),
    arenaGunToggle: document.getElementById('arenaGunToggle'),
    arenaTheaterToggleBtn: document.getElementById('arenaTheaterToggleBtn'),
    arenaFullscreenBtn: document.getElementById('arenaFullscreenBtn'),
    backToStep1Btn: document.getElementById('backToStep1Btn'),
    backToResultBtn: document.getElementById('backToResultBtn'),
    aimCanvas: document.getElementById('aimCanvas'),
    hudTime: document.getElementById('hudTime'),
    hudAcc: document.getElementById('hudAcc'),
    hudHs: document.getElementById('hudHs'),
    arenaStartOverlay: document.getElementById('arenaStartOverlay'),
    promptRoundChip: document.getElementById('promptRoundChip'),
    promptTitle: document.getElementById('promptTitle'),
    promptSensText: document.getElementById('promptSensText'),
    promptDesc: document.getElementById('promptDesc'),
    startRoundBtn: document.getElementById('startRoundBtn'),
    startFullscreenRoundBtn: document.getElementById('startFullscreenRoundBtn'),
    autoFullscreenCheck: document.getElementById('autoFullscreenCheck'),

    // Step 3
    step3RoundTag: document.getElementById('step3RoundTag'),
    testedSensDisplay: document.getElementById('testedSensDisplay'),
    rfAcc: document.getElementById('rfAcc'),
    rfHs: document.getElementById('rfHs'),
    rfTtk: document.getElementById('rfTtk'),
    rfBias: document.getElementById('rfBias'),
    rfAiTip: document.getElementById('rfAiTip'),
    chooseDecreaseBtn: document.getElementById('chooseDecreaseBtn'),
    choosePerfectBtn: document.getElementById('choosePerfectBtn'),
    chooseIncreaseBtn: document.getElementById('chooseIncreaseBtn'),
    nextLowerPreview: document.getElementById('nextLowerPreview'),
    lowerStepPct: document.getElementById('lowerStepPct'),
    nextHigherPreview: document.getElementById('nextHigherPreview'),
    higherStepPct: document.getElementById('higherStepPct'),
    perfectBtnTitle: document.getElementById('perfectBtnTitle'),
    perfectBtnDesc: document.getElementById('perfectBtnDesc'),
    perfectNextHint: document.getElementById('perfectNextHint'),
    retestSameBtn: document.getElementById('retestSameBtn'),
    earlyFinishBtn: document.getElementById('earlyFinishBtn'),

    // Step 4
    resGameTitle: document.getElementById('resGameTitle'),
    resConfidenceBadge: document.getElementById('resConfidenceBadge'),
    resOptimalSens: document.getElementById('resOptimalSens'),
    resDpiVal: document.getElementById('resDpiVal'),
    resEdpiVal: document.getElementById('resEdpiVal'),
    resCmVal: document.getElementById('resCmVal'),
    copyOptimalBtn: document.getElementById('copyOptimalBtn'),
    practiceOptimalBtn: document.getElementById('practiceOptimalBtn'),
    resRangeMin: document.getElementById('resRangeMin'),
    resRangeMax: document.getElementById('resRangeMax'),
    resRangeExplain: document.getElementById('resRangeExplain'),
    resTierLow: document.getElementById('resTierLow'),
    resTierHigh: document.getElementById('resTierHigh'),
    journeyChartCanvas: document.getElementById('journeyChartCanvas'),
    finalRoundChips: document.getElementById('finalRoundChips'),
    crossGameCards: document.getElementById('crossGameCards'),
    continueRefineBtn: document.getElementById('continueRefineBtn'),
    restartAllBtn: document.getElementById('restartAllBtn'),

    toast: document.getElementById('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2500);
  }

  function copyText(text, prefix = '已复制') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text)).then(() => showToast(`${prefix}: ${text}`));
    } else {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(`${prefix}: ${text}`);
    }
  }

  // ==================== 步骤切换导航 ====================
  function goToStep(stepNum) {
    state.step = stepNum;
    document.querySelectorAll('.step-screen').forEach((sec, idx) => {
      sec.classList.toggle('active', idx + 1 === stepNum);
    });

    el.wizardStepsBar.querySelectorAll('.w-step').forEach((node) => {
      const s = Number(node.dataset.step);
      node.classList.toggle('active', s === stepNum);
      node.classList.toggle('done', s < stepNum);
    });

    const game = getGameById(state.gameId);
    el.topMetaText.textContent = `${game.shortName} · ${state.dpi} DPI`;

    // 进入第 2 步默认启用满窗沉浸剧院模式；处于系统全屏时保持整页全屏连续体验，切到第 3/4 步无需退出全屏即可直接鼠标点击！
    const isFs = Boolean(document.fullscreenElement);
    document.body.classList.toggle('in-arena-theater', stepNum === 2 && (state.theaterMode || isFs));
    el.topExitFsBtn.classList.toggle('hidden', !isFs);

    if (stepNum === 2) {
      prepareArenaScreen();
      requestAnimationFrame(() => arena.handleResize());
    } else if (stepNum === 3) {
      renderStep3Decision();
    } else if (stepNum === 4) {
      renderStep4FinalReport();
    }
  }

  // ==================== STEP 1: 游戏、DPI 与适中起始灵敏度计算 ====================
  function initGamePills() {
    const subtitles = {
      valorant: '战术急停 · 爆头线',
      cs2: '经典急停 · 控枪定位',
      apex: '高频机动 · 护甲跟枪',
      ow2: '多维机动 · 混合瞄准',
      cod: '快速开镜 · 连杀转火',
      r6: '小角度架点 · 精密微调'
    };

    el.gamePills.innerHTML = FPS_GAMES.map((g) => `
      <button type="button" class="game-pill ${g.id === state.gameId ? 'active' : ''}" data-game="${g.id}">
        <strong>${g.shortName}</strong>
        <span>${subtitles[g.id] || g.engine}</span>
      </button>
    `).join('');
  }

  function recomputeModerateStartSens() {
    const game = getGameById(state.gameId);
    const targetCm = MODERATE_CM360[game.id] || 40.0;
    const modSens = calcSensFromCm360(targetCm, state.dpi, game.yaw);
    state.currentSens = Number(modSens.toFixed(4));
    el.startSensInput.value = formatSens(state.currentSens, game.id);
    updateStartCmHint();
  }

  function updateStartCmHint() {
    const game = getGameById(state.gameId);
    const cm = calcCm360(state.dpi, state.currentSens, game.yaw);
    const style = classifyAimStyle(cm);
    el.startCmHint.textContent = `(约 ${cm.toFixed(1)} cm/360° · ${style.label})`;
    el.topMetaText.textContent = `${game.shortName} · ${state.dpi} DPI`;
  }

  function resetCalibrationSession() {
    state.roundNumber = 1;
    state.lowerBound = null;
    state.upperBound = null;
    state.autoStepRatio = 0.22;
    state.lastSummary = null;
    state.sessionRounds = [];
    state.freePractice = false;
  }

  // ==================== STEP 2: 3D 靶场准备与运行 ====================
  const arena = new AimArena(el.aimCanvas, {
    onStart() {
      el.arenaStartOverlay.classList.add('hidden');
    },
    onTick(tick) {
      el.hudTime.textContent = state.freePractice
        ? `${tick.timeLeft.toFixed(0)}s`
        : `${tick.timeLeft.toFixed(1)}s`;
      el.hudAcc.textContent = `${tick.accuracy}%`;
      el.hudHs.textContent = tick.mode === 'track' ? '--' : `${tick.hsRate || 0}%`;
    },
    onFinish(summary) {
      if (state.freePractice) {
        el.arenaStartOverlay.classList.remove('hidden');
        el.promptRoundChip.textContent = '自由验证已暂停';
        el.promptTitle.innerHTML = `当前灵敏度 <span class="mono accent-cyan">${formatSens(state.currentSens, state.gameId)}</span>`;
        el.promptDesc.textContent = `刚才命中率 ${summary.accuracy}% · 爆头率 ${summary.hsRate || 0}%。可继续自由练习或返回报告页。`;
        el.startRoundBtn.textContent = '继续自由练习';
        return;
      }

      // 若刚锁鼠标一枪未开就按了 ESC，留在当前页方便调整枪械/全屏
      const hasValidEngagement = !summary.aborted || summary.shots >= 3 || (summary.mode === 'track' && summary.score >= 15);
      if (!hasValidEngagement) {
        el.arenaStartOverlay.classList.remove('hidden');
        return;
      }

      state.lastSummary = summary;
      goToStep(3);
    }
  });

  function prepareArenaScreen() {
    const game = getGameById(state.gameId);
    const sensStr = formatSens(state.currentSens, game.id);

    el.arenaCurrentSens.textContent = sensStr;
    el.arenaStartOverlay.classList.remove('hidden');

    if (state.freePractice) {
      el.arenaRoundBadge.textContent = '结果验证';
      el.arenaFreeTag.classList.remove('hidden');
      el.backToStep1Btn.classList.add('hidden');
      el.backToResultBtn.classList.remove('hidden');

      el.promptRoundChip.textContent = '自由靶场验证模式';
      el.promptTitle.innerHTML = `实战检验你的最佳灵敏度 <span class="mono accent-cyan">${sensStr}</span>`;
      el.promptDesc.textContent = '不限时长，尽情体验急停点射、开镜与横移跟枪，按 F 切换全屏，按 ESC 暂停返回报告。';
      el.startRoundBtn.innerHTML = '进入自由练习 <span class="key-tag">Space</span>';

      arena.configure({
        sens: state.currentSens,
        yaw: game.yaw,
        fovDeg: game.fov,
        freeMode: true,
        duration: 0.1
      });
      el.hudTime.textContent = '自由';
    } else {
      el.arenaRoundBadge.textContent = `第 ${state.roundNumber} 轮感受`;
      el.arenaFreeTag.classList.add('hidden');
      el.backToStep1Btn.classList.remove('hidden');
      el.backToResultBtn.classList.add('hidden');

      el.promptRoundChip.textContent = state.roundNumber === 1
        ? `第 1 轮 · 适中起点 (${state.duration}秒)`
        : `第 ${state.roundNumber} 轮 · 调整后感受 (${state.duration}秒)`;
      el.promptTitle.innerHTML = `感受灵敏度 <span class="mono accent-cyan">${sensStr}</span> 的拉枪快慢`;
      el.promptDesc.textContent = state.roundNumber === 1
        ? '场内会同时出现 2 个立体假人，自然在假人之间拉枪点射，体会准星是偏快甩过头、还是偏慢拉不动。'
        : '对比上一轮，感受这次拉枪急停和微调爆头是否更跟手。';
      el.startRoundBtn.innerHTML = `开始 ${state.duration} 秒感受 <span class="key-tag">Space</span>`;

      arena.configure({
        sens: state.currentSens,
        yaw: game.yaw,
        fovDeg: game.fov,
        freeMode: false,
        duration: state.duration
      });
      el.hudTime.textContent = `${state.duration.toFixed(1)}s`;
    }

    el.hudAcc.textContent = '0%';
    el.hudHs.textContent = '0%';
  }

  // ==================== STEP 3: 选择增大 / 减小与自适应二分步长算法 ====================
  function computeNextCandidates() {
    const cur = state.currentSens;

    if (state.scaleMode === 'fine') {
      return { lower: cur * 0.95, higher: cur * 1.05, lowPct: -5, highPct: 5 };
    }
    if (state.scaleMode === 'wide') {
      return { lower: cur * 0.75, higher: cur * 1.25, lowPct: -25, highPct: 25 };
    }

    // 智能收敛模式 (Auto Binary Search + Adaptive Decay):
    // 若用户已经在高低两侧都踩过点 (形成上下界夹逼)，向对应边界折半取中点！
    let lower;
    let higher;

    if (state.lowerBound !== null && state.lowerBound < cur * 0.985) {
      lower = (cur + state.lowerBound) / 2;
    } else {
      lower = cur * (1 - state.autoStepRatio);
    }

    if (state.upperBound !== null && state.upperBound > cur * 1.015) {
      higher = (cur + state.upperBound) / 2;
    } else {
      higher = cur * (1 + state.autoStepRatio);
    }

    // 保证最小有效感知差距至少 ±2.5%
    lower = Math.min(cur * 0.975, lower);
    higher = Math.max(cur * 1.025, higher);

    const lowPct = Math.round(((lower - cur) / cur) * 100);
    const highPct = Math.round(((higher - cur) / cur) * 100);
    return { lower, higher, lowPct, highPct };
  }

  function renderStep3Decision() {
    const game = getGameById(state.gameId);
    const sum = state.lastSummary || { accuracy: 0, hsRate: 0, avgTtk: 0, overFlicks: 0, underFlicks: 0, biasLabel: '均衡', mode: 'flick' };
    const sensStr = formatSens(state.currentSens, game.id);

    el.step3RoundTag.textContent = `第 ${state.roundNumber} 轮感受完成 · 累计已测 ${state.sessionRounds.length + 1} 轮`;
    el.testedSensDisplay.textContent = sensStr;

    el.rfAcc.textContent = `${sum.accuracy}%`;
    el.rfHs.textContent = sum.mode === 'track' ? '--' : `${sum.hsRate || 0}%`;
    el.rfTtk.textContent = sum.avgTtk ? `${sum.avgTtk}ms` : `${sum.score || 0}分`;
    el.rfBias.textContent = sum.biasLabel;

    // 一句话智能观察提示
    if (sum.overFlicks >= 2 && sum.overFlicks > sum.underFlicks * 1.35) {
      el.rfAiTip.textContent = `💡 靶场数据观察：刚才出现了 ${sum.overFlicks} 次拉枪过冲（准星甩过目标），如果你也觉得偏飘，推荐选择【减小灵敏度】。`;
    } else if (sum.underFlicks >= 2 && sum.underFlicks > sum.overFlicks * 1.35) {
      el.rfAiTip.textContent = `💡 靶场数据观察：刚才出现了 ${sum.underFlicks} 次拉枪欠冲（没拉到位就开火），如果你也觉得吃力，推荐选择【增大灵敏度】。`;
    } else {
      el.rfAiTip.textContent = `💡 靶场数据观察：刚才过冲 (${sum.overFlicks}) 与欠冲 (${sum.underFlicks}) 比较平衡，请直接按你手腕/手臂的主观舒适感选择。`;
    }

    updateDecisionPreviews();

    // 当已测 ≥2 轮时允许随时提前结算
    el.earlyFinishBtn.classList.toggle('hidden', state.sessionRounds.length < 2);
  }

  function updateDecisionPreviews() {
    const game = getGameById(state.gameId);
    const { lower, higher, lowPct, highPct } = computeNextCandidates();

    el.nextLowerPreview.textContent = formatSens(lower, game.id);
    el.lowerStepPct.textContent = `(${lowPct}%)`;

    el.nextHigherPreview.textContent = formatSens(higher, game.id);
    el.higherStepPct.textContent = `(+${highPct}%)`;
  }

  function recordCurrentRoundAndAdvance(userChoice) {
    const game = getGameById(state.gameId);
    const sum = state.lastSummary || { accuracy: 75, hsRate: 30, avgTtk: 450, shots: 10, hits: 7, overFlicks: 0, underFlicks: 0, mode: 'flick' };
    const cm = calcCm360(state.dpi, state.currentSens, game.yaw);
    const perfScore = computeSamplePerfScore(sum);

    state.sessionRounds.push({
      round: state.roundNumber,
      sens: state.currentSens,
      cm360: cm,
      summary: sum,
      perfScore,
      userChoice // 'decrease' (觉得太快) | 'increase' (觉得太慢) | 'perfect' (觉得正好)
    });

    // 同步沉淀至全局持久化样本池
    addTelemetrySample({
      source: 'arena',
      mode: sum.mode || 'flick',
      cm360: cm,
      origGameId: game.id,
      origDpi: state.dpi,
      origSens: state.currentSens,
      accuracy: sum.accuracy,
      avgTtk: sum.avgTtk,
      shots: sum.shots,
      hits: sum.hits,
      score: sum.score,
      overFlicks: sum.overFlicks,
      underFlicks: sum.underFlicks,
      biasLabel: sum.biasLabel
    });

    if (userChoice === 'perfect') {
      goToStep(4);
      return;
    }

    const { lower, higher } = computeNextCandidates();

    if (userChoice === 'decrease') {
      // 当前值偏快 -> 更新上界 upperBound
      state.upperBound = state.upperBound === null
        ? state.currentSens
        : Math.min(state.upperBound, state.currentSens);
      state.currentSens = Number(lower.toFixed(4));
    } else if (userChoice === 'increase') {
      // 当前值偏慢 -> 更新下界 lowerBound
      state.lowerBound = state.lowerBound === null
        ? state.currentSens
        : Math.max(state.lowerBound, state.currentSens);
      state.currentSens = Number(higher.toFixed(4));
    }

    // 每轮智能收敛衰减步长，最多 6 轮自动锁定最优区间
    if (state.lowerBound !== null && state.upperBound !== null) {
      state.autoStepRatio = Math.max(0.035, state.autoStepRatio * 0.62);
    } else {
      state.autoStepRatio = Math.max(0.06, state.autoStepRatio * 0.82);
    }

    state.roundNumber += 1;

    // 若已连续测试满 6 轮且上下界已高度收敛 (<4.5%)，自动生成最终报告
    const bracketSpan = (state.lowerBound && state.upperBound)
      ? Math.abs(state.upperBound - state.lowerBound) / state.currentSens
      : 1;
    if (state.sessionRounds.length >= 6 && bracketSpan < 0.05) {
      showToast('已完成 6 轮精细收敛，自动为你生成最佳推荐区间！');
      goToStep(4);
      return;
    }

    goToStep(2);
  }

  // ==================== STEP 4: 融合主观反馈与多轮实测数据的推荐区间计算 ====================
  function computeSessionRecommendation() {
    const game = getGameById(state.gameId);
    const rounds = state.sessionRounds;

    if (rounds.length === 0) {
      return {
        optimal: state.currentSens,
        min: state.currentSens * 0.94,
        max: state.currentSens * 1.06,
        confidence: 60
      };
    }

    // 1. 结合每一轮的实测表现分 + 用户主观“正好”高权重 + 过冲零点修正进行加权回归
    let sumW = 0;
    let sumWSens = 0;

    rounds.forEach((r, idx) => {
      const sum = r.summary;
      const shots = Math.max(4, sum.shots || 4);
      const netOver = Math.max(-0.4, Math.min(0.4, ((sum.overFlicks || 0) - (sum.underFlicks || 0)) / shots));
      const objIdeal = r.sens * (1 - netOver * 0.18);

      // 主观方向修正：若用户明确选了“太快(decrease)”，它的理想锚点应略低于该轮值；选了“太慢(increase)”应略高于该轮值
      let subjIdeal = r.sens;
      if (r.userChoice === 'decrease') subjIdeal = r.sens * 0.91;
      else if (r.userChoice === 'increase') subjIdeal = r.sens * 1.09;

      const blendedTarget = r.userChoice === 'perfect'
        ? (r.sens * 0.78 + objIdeal * 0.22)
        : (subjIdeal * 0.55 + objIdeal * 0.45);

      const recencyBonus = 1 + idx * 0.18; // 越靠后的收敛轮次权重越高
      const choiceBonus = r.userChoice === 'perfect' ? 2.2 : 1.0;
      const perfFactor = Math.pow(Math.max(25, r.perfScore) / 100, 1.8);
      const w = perfFactor * recencyBonus * choiceBonus;

      sumW += w;
      sumWSens += w * blendedTarget;
    });

    let optimal = sumW > 0 ? sumWSens / sumW : state.currentSens;

    // 若形成了有效主观上下界 [lowerBound, upperBound]，确保最优值严格落在用户认可的舒适夹逼带内
    if (state.lowerBound !== null && state.upperBound !== null && state.lowerBound < state.upperBound) {
      const pad = (state.upperBound - state.lowerBound) * 0.12;
      optimal = Math.max(state.lowerBound + pad, Math.min(state.upperBound - pad, optimal));
    }

    // 2. 计算推荐灵敏度黄金区间 [min, max]
    // 随测试轮数增加收窄不确定度，同时保留战术架点与机动跟枪的合理生理微调宽度 (±3.8% ~ ±7.5%)
    const n = rounds.length;
    let halfRatio = n === 1 ? 0.068 : (n === 2 ? 0.056 : Math.max(0.038, 0.062 - n * 0.005));

    let min = optimal * (1 - halfRatio);
    let max = optimal * (1 + halfRatio);

    if (state.lowerBound !== null && state.lowerBound < optimal) {
      min = Math.max(min, (state.lowerBound + optimal) / 2);
    }
    if (state.upperBound !== null && state.upperBound > optimal) {
      max = Math.min(max, (state.upperBound + optimal) / 2);
    }

    // 保持区间至少有 ±3.2% 的实用战术微调空间
    min = Math.min(min, optimal * 0.968);
    max = Math.max(max, optimal * 1.032);

    // 3. 置信度评分
    const hasBracket = state.lowerBound !== null && state.upperBound !== null;
    const hasPerfect = rounds.some((r) => r.userChoice === 'perfect');
    const confidence = Math.min(
      98,
      Math.round(52 + Math.min(30, n * 7.5) + (hasBracket ? 10 : 0) + (hasPerfect ? 6 : 0))
    );

    return { optimal, min, max, confidence, game };
  }

  function renderStep4FinalReport() {
    const rec = computeSessionRecommendation();
    const game = rec.game || getGameById(state.gameId);

    const optStr = formatSens(rec.optimal, game.id);
    const minStr = formatSens(rec.min, game.id);
    const maxStr = formatSens(rec.max, game.id);
    const cm = calcCm360(state.dpi, rec.optimal, game.yaw);
    const style = classifyAimStyle(cm);

    el.resGameTitle.textContent = game.shortName;
    el.resConfidenceBadge.textContent = `基于 ${state.sessionRounds.length} 轮测试分析 · 置信度 ${rec.confidence}%`;

    el.resOptimalSens.textContent = optStr;
    el.resDpiVal.textContent = state.dpi;
    el.resEdpiVal.textContent = Math.round(state.dpi * rec.optimal);
    el.resCmVal.textContent = `${cm.toFixed(1)} cm (${style.label})`;

    el.resRangeMin.textContent = minStr;
    el.resRangeMax.textContent = maxStr;
    el.resTierLow.textContent = `${minStr} – ${formatSens((rec.min + rec.optimal) / 2, game.id)}`;
    el.resTierHigh.textContent = `${formatSens((rec.optimal + rec.max) / 2, game.id)} – ${maxStr}`;

    drawJourneyChart(el.journeyChartCanvas, state.sessionRounds, rec, game.id);

    const choiceLabels = {
      decrease: '觉得偏快 ↓',
      increase: '觉得偏慢 ↑',
      perfect: '手感正好 ✓'
    };
    el.finalRoundChips.innerHTML = state.sessionRounds.map((r) => `
      <span class="rh-chip">
        R${r.round}: <strong class="mono">${formatSens(r.sens, game.id)}</strong>
        (命中 ${r.summary.accuracy}% · ${choiceLabels[r.userChoice]})
      </span>
    `).join('');

    // 跨游戏一键复制卡
    el.crossGameCards.innerHTML = FPS_GAMES.map((g) => {
      const eq = convertSensitivity(game.id, rec.optimal, state.dpi, g.id, state.dpi);
      const fmt = formatSens(eq, g.id);
      return `
        <div class="cross-mini-card" data-copy="${fmt}" data-gname="${g.shortName}" title="点击复制">
          <div>
            <span>${g.shortName}</span>
            <strong class="mono">${fmt}</strong>
          </div>
          <span class="accent-cyan" style="font-size:0.74rem;">复制</span>
        </div>
      `;
    }).join('');
  }

  function drawJourneyChart(canvas, rounds, rec, gameId) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const padL = 56;
    const padR = 32;
    const padT = 26;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const vals = rounds.map((r) => r.sens);
    vals.push(rec.min, rec.max, rec.optimal);

    const minV = Math.min(...vals) * 0.88;
    const maxV = Math.max(...vals) * 1.12;
    const span = Math.max(0.001, maxV - minV);

    const toY = (v) => padT + plotH - ((v - minV) / span) * plotH;
    const toX = (idx) => rounds.length <= 1
      ? padL + plotW * 0.5
      : padL + (plotW * idx) / (rounds.length - 1);

    // 推荐灵敏度黄金区间横向高亮色带
    const yTop = toY(rec.max);
    const yBot = toY(rec.min);
    const bandGrad = ctx.createLinearGradient(padL, 0, w - padR, 0);
    bandGrad.addColorStop(0, 'rgba(0, 240, 255, 0.14)');
    bandGrad.addColorStop(1, 'rgba(16, 185, 129, 0.22)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(padL, yTop, plotW, Math.max(4, yBot - yTop));

    // 最佳中心虚线
    const yOpt = toY(rec.optimal);
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(padL, yOpt);
    ctx.lineTo(w - padR, yOpt);
    ctx.stroke();
    ctx.restore();

    // Y 轴刻度标注 (自适应浅色/暗夜主题高对比文字)
    const isDark = document.body.classList.contains('theme-dark');
    ctx.font = '11px JetBrains Mono, monospace';
    [minV, rec.optimal, maxV].forEach((v, i) => {
      const y = toY(v);
      ctx.fillStyle = i === 1 ? '#059669' : (isDark ? '#94a3b8' : '#64748b');
      ctx.fillText(formatSens(v, gameId), 8, y + 4);
    });

    // 绘制多轮灵敏度调整折线
    if (rounds.length > 1) {
      ctx.beginPath();
      rounds.forEach((r, i) => {
        const x = toX(i);
        const y = toY(r.sens);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = isDark ? '#38bdf8' : '#0284c7';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 绘制每轮测试节点
    rounds.forEach((r, i) => {
      const x = toX(i);
      const y = toY(r.sens);
      const col = r.userChoice === 'perfect'
        ? '#059669'
        : (r.userChoice === 'decrease' ? '#ff4655' : '#d97706');

      ctx.save();
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
      ctx.font = '600 11px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(formatSens(r.sens, gameId), x, y - 11);
      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.fillText(`第${r.round}轮`, x, h - 10);
    });
    ctx.textAlign = 'left';
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    el.brandHomeBtn.addEventListener('click', () => {
      if (arena.running) arena.stop(true);
      resetCalibrationSession();
      recomputeModerateStartSens();
      goToStep(1);
    });

    // 明亮 / 暗夜主题一键切换（默认明亮战术灰白主题）
    const applyTheme = (isDark) => {
      document.body.classList.toggle('theme-dark', isDark);
      if (el.themeToggleBtn) {
        el.themeToggleBtn.textContent = isDark ? '☀️ 明亮' : '🌙 暗夜';
      }
      if (state.step === 4) renderStep4FinalReport();
    };
    applyTheme(localStorage.getItem('xunzhun_theme') === 'dark');

    if (el.themeToggleBtn) {
      el.themeToggleBtn.addEventListener('click', () => {
        const nextDark = !document.body.classList.contains('theme-dark');
        localStorage.setItem('xunzhun_theme', nextDark ? 'dark' : 'light');
        applyTheme(nextDark);
      });
    }

    // Step 1: 游戏选择
    el.gamePills.addEventListener('click', (e) => {
      const pill = e.target.closest('.game-pill');
      if (!pill) return;
      state.gameId = pill.dataset.game;
      el.gamePills.querySelectorAll('.game-pill').forEach((p) => p.classList.toggle('active', p === pill));
      recomputeModerateStartSens();
    });

    // Step 1: DPI 卡片与自定义输入
    el.dpiCards.addEventListener('click', (e) => {
      const card = e.target.closest('.dpi-card');
      if (!card) return;
      state.dpi = Number(card.dataset.dpi);
      el.dpiInput.value = state.dpi;
      el.dpiCards.querySelectorAll('.dpi-card').forEach((c) => c.classList.toggle('active', c === card));
      recomputeModerateStartSens();
    });

    el.dpiInput.addEventListener('input', () => {
      const v = parseFloat(el.dpiInput.value);
      if (v >= 100 && v <= 25600) {
        state.dpi = v;
        el.dpiCards.querySelectorAll('.dpi-card').forEach((c) => {
          c.classList.toggle('active', Number(c.dataset.dpi) === v);
        });
        recomputeModerateStartSens();
      }
    });

    el.startSensInput.addEventListener('input', () => {
      const v = parseFloat(el.startSensInput.value);
      if (v > 0) {
        state.currentSens = v;
        updateStartCmHint();
      }
    });

    el.durationPills.addEventListener('click', (e) => {
      const btn = e.target.closest('.dur-pill');
      if (!btn) return;
      state.duration = Number(btn.dataset.dur);
      el.durationPills.querySelectorAll('.dur-pill').forEach((b) => b.classList.toggle('active', b === btn));
    });

    el.goStep2Btn.addEventListener('click', () => {
      resetCalibrationSession();
      const inputVal = parseFloat(el.startSensInput.value);
      if (inputVal > 0) state.currentSens = inputVal;
      goToStep(2);
    });

    // Step 2: 靶场控制、自动全屏与满窗切换
    el.autoFullscreenCheck.checked = state.autoFullscreen;
    el.autoFullscreenCheck.addEventListener('change', () => {
      state.autoFullscreen = el.autoFullscreenCheck.checked;
      localStorage.setItem('senslab_auto_fs', state.autoFullscreen ? '1' : '0');
    });

    el.startRoundBtn.addEventListener('click', () => {
      arena.start(state.autoFullscreen);
    });

    el.startFullscreenRoundBtn.addEventListener('click', () => {
      arena.start(true);
    });

    el.arenaTheaterToggleBtn.addEventListener('click', () => {
      state.theaterMode = !state.theaterMode;
      document.body.classList.toggle('in-arena-theater', state.step === 2 && state.theaterMode);
      el.arenaTheaterToggleBtn.textContent = state.theaterMode ? '🗖 窗口化' : '🗗 满窗视野';
      requestAnimationFrame(() => arena.handleResize());
    });

    document.addEventListener('fullscreenchange', () => {
      const isFs = Boolean(document.fullscreenElement);
      el.arenaFullscreenBtn.textContent = isFs ? '退出全屏 [F]' : '⛶ 全屏 [F]';
      el.topExitFsBtn.classList.toggle('hidden', !isFs);
      document.body.classList.toggle('in-arena-theater', state.step === 2 && (state.theaterMode || isFs));
    });

    el.topExitFsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    });

    // 全局便捷键盘快捷键 (F 全屏 / Space 开始 / V 切换满窗 / Step3 1-2-3与方向键快速选择)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();

      // Step 2 未开测准备状态下的快捷键
      if (state.step === 2 && !arena.running) {
        if (key === 'f') {
          e.preventDefault();
          arena.start(true);
          return;
        }
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          arena.start(state.autoFullscreen);
          return;
        }
        if (key === 'v') {
          e.preventDefault();
          el.arenaTheaterToggleBtn.click();
          return;
        }
      }

      // Step 3 选择增大/减小页的纯键盘快捷键 (同样支持按 F 切换全屏)
      if (state.step === 3) {
        if (key === 'f') {
          e.preventDefault();
          arena.toggleFullscreen();
          return;
        }
        if (key === '1' || e.code === 'ArrowLeft') {
          e.preventDefault();
          recordCurrentRoundAndAdvance('decrease');
        } else if (key === '2' || e.code === 'Enter') {
          e.preventDefault();
          recordCurrentRoundAndAdvance('perfect');
        } else if (key === '3' || e.code === 'ArrowRight') {
          e.preventDefault();
          recordCurrentRoundAndAdvance('increase');
        } else if (key === 'r') {
          e.preventDefault();
          goToStep(2);
        }
      }
    });

    el.arenaModeToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('.m-btn');
      if (!btn) return;
      el.arenaModeToggle.querySelectorAll('.m-btn').forEach((b) => b.classList.toggle('active', b === btn));
      arena.configure({ mode: btn.dataset.mode });
    });

    el.arenaGunToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('.m-btn');
      if (!btn) return;
      el.arenaGunToggle.querySelectorAll('.m-btn').forEach((b) => b.classList.toggle('active', b === btn));
      arena.configure({ weaponStyle: btn.dataset.gun });
    });

    el.arenaFullscreenBtn.addEventListener('click', () => arena.toggleFullscreen());

    el.backToStep1Btn.addEventListener('click', () => {
      if (arena.running) arena.stop(true);
      goToStep(1);
    });

    el.backToResultBtn.addEventListener('click', () => {
      if (arena.running) arena.stop(true);
      state.freePractice = false;
      goToStep(4);
    });

    // Step 3: 增大 / 减小 / 正好
    el.chooseDecreaseBtn.addEventListener('click', () => recordCurrentRoundAndAdvance('decrease'));
    el.choosePerfectBtn.addEventListener('click', () => recordCurrentRoundAndAdvance('perfect'));
    el.chooseIncreaseBtn.addEventListener('click', () => recordCurrentRoundAndAdvance('increase'));

    document.querySelectorAll('.scale-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.scaleMode = chip.dataset.scale;
        document.querySelectorAll('.scale-chip').forEach((c) => c.classList.toggle('active', c === chip));
        updateDecisionPreviews();
      });
    });

    el.retestSameBtn.addEventListener('click', () => {
      goToStep(2);
    });

    el.earlyFinishBtn.addEventListener('click', () => {
      recordCurrentRoundAndAdvance('perfect');
    });

    // Step 4: 最终报告操作
    el.copyOptimalBtn.addEventListener('click', () => {
      copyText(el.resOptimalSens.textContent, '已复制最佳灵敏度');
    });

    el.practiceOptimalBtn.addEventListener('click', () => {
      const rec = computeSessionRecommendation();
      state.currentSens = Number(rec.optimal.toFixed(4));
      state.freePractice = true;
      goToStep(2);
    });

    el.continueRefineBtn.addEventListener('click', () => {
      const rec = computeSessionRecommendation();
      state.currentSens = Number(rec.optimal.toFixed(4));
      state.freePractice = false;
      state.roundNumber = state.sessionRounds.length + 1;
      state.scaleMode = 'fine';
      document.querySelectorAll('.scale-chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.scale === 'fine');
      });
      goToStep(2);
    });

    el.restartAllBtn.addEventListener('click', () => {
      resetCalibrationSession();
      recomputeModerateStartSens();
      goToStep(1);
    });

    el.crossGameCards.addEventListener('click', (e) => {
      const card = e.target.closest('.cross-mini-card');
      if (!card) return;
      copyText(card.dataset.copy, `已复制 ${card.dataset.gname} 灵敏度`);
    });
  }

  // 初始化启动
  initGamePills();
  recomputeModerateStartSens();
  bindEvents();
})();
