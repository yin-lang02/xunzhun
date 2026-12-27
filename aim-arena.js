// SENS.LAB 3D WebGL 第一人称射击训练场引擎 (Three.js 真实 3D 场馆 + 持枪模型 + 战术机器人爆头判定 + WASD急停/开镜)
class AimArena {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.hudCanvas = document.getElementById('hudCanvas');
    this.hudCtx = this.hudCanvas ? this.hudCanvas.getContext('2d') : null;
    this.callbacks = callbacks || {};

    // 核心配置参数
    this.mode = 'flick';          // 'flick' | 'track' | 'micro'
    this.targetType = 'bot';      // 'bot' (战术机器人) | 'orb' (3D球靶)
    this.weaponStyle = 'rifle';   // 'rifle' | 'pistol' | 'none'
    this.duration = 20;
    this.freeMode = false;
    this.sens = 0.35;
    this.yaw = 0.07;
    this.fovDeg = 103;            // 游戏水平 HFOV (16:9 基准)
    this.crosshairStyle = 'cross';
    this.crosshairColor = '#00f0ff';

    // 运行状态
    this.running = false;
    this.locked = false;
    this.transitioningFullscreen = false;
    this.supportsUnadjusted = true;
    this.timeLeft = this.duration;
    this.lastFrameTime = 0;
    this.rafId = null;

    // 玩家第一人称物理状态 (米 / 度)
    this.playerPos = { x: 0, y: 1.65, z: 2.2 };
    this.playerVel = { x: 0, y: 0, z: 0 };
    this.onGround = true;
    this.keys = { w: false, a: false, s: false, d: false };
    this.camYaw = 0;   // 向右为正 (度)
    this.camPitch = 0; // 向上为正 (度)
    this.isAds = false;
    this.adsBlend = 0;
    this.mouseDownLeft = false;
    this.autoFireCooldown = 0;

    // 武器动效状态
    this.recoilKick = 0;
    this.recoilPitchVis = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.walkBobPhase = 0;
    this.reloadTimer = 0;
    this.muzzleFlashTimer = 0;

    // HUD 反馈状态
    this.hitmarkerTimer = 0;
    this.hitmarkerHeadshot = false;
    this.floatingPopups = []; // { worldPos, text, isHead, life, maxLife }

    // 3D 实体列表
    this.activeTargets = [];
    this.tracers = [];
    this.sparks = [];
    this.decals = [];
    this.envMeshes = [];

    this.audioCtx = null;
    this.resetStats();

    this.initThreeWorld();
    this.bindEvents();
    this.handleResize();
    this.spawnPreviewScene();
    this.renderFrame(0.016);
  }

  resetStats() {
    this.shots = 0;
    this.hits = 0;
    this.kills = 0;
    this.headshots = 0;
    this.ttkList = [];
    this.overFlicks = 0;
    this.underFlicks = 0;
    this.trackTimeTotal = 0;
    this.trackTimeOnTarget = 0;
    this.targetSpawnTime = performance.now();
    this.flickStartYaw = 0;
    this.passedCurrentTarget = false;
  }

  configure(opts = {}) {
    let needRespawnPreview = false;
    if (opts.mode && opts.mode !== this.mode) {
      this.mode = opts.mode;
      needRespawnPreview = true;
    }
    if (opts.targetType && opts.targetType !== this.targetType) {
      this.targetType = opts.targetType;
      needRespawnPreview = true;
    }
    if (opts.weaponStyle && opts.weaponStyle !== this.weaponStyle) {
      this.weaponStyle = opts.weaponStyle;
      this.rebuildWeaponViewmodel();
    }
    if (typeof opts.freeMode === 'boolean') {
      this.freeMode = opts.freeMode;
    }
    if (opts.duration) {
      this.duration = opts.duration;
      if (!this.running) this.timeLeft = opts.duration;
    }
    if (typeof opts.sens === 'number' && opts.sens > 0) this.sens = opts.sens;
    if (typeof opts.yaw === 'number' && opts.yaw > 0) this.yaw = opts.yaw;
    if (typeof opts.fovDeg === 'number' && opts.fovDeg > 40) {
      this.fovDeg = opts.fovDeg;
      this.updateCameraProjection();
    }
    if (opts.crosshairStyle) this.crosshairStyle = opts.crosshairStyle;
    if (opts.crosshairColor) this.crosshairColor = opts.crosshairColor;

    if (!this.running) {
      if (needRespawnPreview) this.spawnPreviewScene();
      this.renderFrame(0.016);
    }
  }

  // ==================== WebGL / Three.js 场景与程序化贴图构建 ====================
  initThreeWorld() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.autoClear = false;

    // 主世界场景
    this.worldScene = new THREE.Scene();
    this.worldScene.background = new THREE.Color(0x0b1018);
    this.worldScene.fog = new THREE.FogExp2(0x0b1018, 0.016);

    this.worldCamera = new THREE.PerspectiveCamera(70, 2, 0.1, 120);
    this.worldCamera.rotation.order = 'YXZ';

    // 第一人称武器独立叠加场景 (防止枪管穿墙)
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(58, 2, 0.02, 10);

    this.raycaster = new THREE.Raycaster();

    this.buildLighting();
    this.buildShootingRangeArchitecture();
    this.rebuildWeaponViewmodel();
  }

  buildLighting() {
    // 场馆环境光 + 半球天空地光
    const hemi = new THREE.HemisphereLight(0x9ec5ff, 0x1c222e, 0.68);
    this.worldScene.add(hemi);

    // 主顶棚战术投光灯 (带阴影)
    const dirLight = new THREE.DirectionalLight(0xf8fafc, 0.92);
    dirLight.position.set(6, 14, 4);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 48;
    dirLight.shadow.camera.left = -16;
    dirLight.shadow.camera.right = 16;
    dirLight.shadow.camera.top = 12;
    dirLight.shadow.camera.bottom = -30;
    this.worldScene.add(dirLight);

    // 远端青色冷光与近端战术暖光点缀
    const cyanBackLight = new THREE.PointLight(0x00f0ff, 0.75, 28);
    cyanBackLight.position.set(0, 5.5, -22);
    this.worldScene.add(cyanBackLight);

    const redSideLight = new THREE.PointLight(0xff4655, 0.45, 22);
    redSideLight.position.set(-10, 4, -10);
    this.worldScene.add(redSideLight);

    // 枪口火光动态点光源
    this.worldMuzzleLight = new THREE.PointLight(0xffb74d, 0, 9);
    this.worldScene.add(this.worldMuzzleLight);

    // 持枪视角灯光
    const vHemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95);
    this.viewScene.add(vHemi);
    const vDir = new THREE.DirectionalLight(0xffffff, 0.9);
    vDir.position.set(1.5, 3, 2);
    this.viewScene.add(vDir);
    this.viewMuzzleLight = new THREE.PointLight(0xffaa33, 0, 3);
    this.viewScene.add(this.viewMuzzleLight);
  }

  createFloorTexture() {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d');

    // 深灰战术防滑地面基底
    ctx.fillStyle = '#151c27';
    ctx.fillRect(0, 0, 1024, 1024);

    // 细网格砖缝
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.lineWidth = 2;
    const step = 64;
    for (let i = 0; i <= 1024; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 1024);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(1024, i);
      ctx.stroke();
    }

    // 中轴引导线与射击道分界线
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(512, 0);
    ctx.lineTo(512, 1024);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 70, 85, 0.24)';
    ctx.lineWidth = 3;
    [220, 804].forEach((x) => {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 1024);
      ctx.stroke();
    });

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 3);
    tex.anisotropy = 4;
    return tex;
  }

  createWallTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#121822';
    ctx.fillRect(0, 0, 512, 512);

    // 工业装甲墙板接缝
    ctx.strokeStyle = '#1f293b';
    ctx.lineWidth = 4;
    for (let y = 0; y <= 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    for (let x = 0; x <= 512; x += 256) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }

    // 战术警戒斜纹腰线
    ctx.fillStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.fillRect(0, 246, 512, 10);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 2);
    return tex;
  }

  createDistanceStripTexture(label) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 64);

    ctx.fillStyle = 'rgba(0, 240, 255, 0.16)';
    ctx.fillRect(0, 28, 512, 6);

    ctx.fillStyle = '#0b111a';
    ctx.fillRect(196, 10, 120, 44);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(196, 10, 120, 44);

    ctx.fillStyle = '#00f0ff';
    ctx.font = 'bold 24px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 256, 40);
    return new THREE.CanvasTexture(c);
  }

  buildShootingRangeArchitecture() {
    this.envMeshes = [];

    // 1. 地面 (宽 28m × 深 42m)
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.createFloorTexture(),
      roughness: 0.72,
      metalness: 0.18
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 42), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -13);
    floor.receiveShadow = true;
    this.worldScene.add(floor);
    this.envMeshes.push(floor);

    // 地面距离标尺线 (10M / 15M / 20M / 25M)
    [
      { z: -8, text: '10M' },
      { z: -13, text: '15M' },
      { z: -18, text: '20M' },
      { z: -23, text: '25M' }
    ].forEach((m) => {
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 1.3),
        new THREE.MeshBasicMaterial({ map: this.createDistanceStripTexture(m.text), transparent: true })
      );
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.012, m.z);
      this.worldScene.add(strip);
    });

    // 2. 左右侧墙 & 远端防弹背墙 & 顶棚
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.createWallTexture(),
      roughness: 0.65,
      metalness: 0.25
    });

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 42), wallMat);
    leftWall.position.set(-14, 4.5, -13);
    leftWall.receiveShadow = true;
    this.worldScene.add(leftWall);
    this.envMeshes.push(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 42), wallMat);
    rightWall.position.set(14, 4.5, -13);
    rightWall.receiveShadow = true;
    this.worldScene.add(rightWall);
    this.envMeshes.push(rightWall);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(28, 9, 0.8), wallMat);
    backWall.position.set(0, 4.5, -31);
    backWall.receiveShadow = true;
    this.worldScene.add(backWall);
    this.envMeshes.push(backWall);

    // 远端背墙战术吸音靶板 + 发光爆头水平基准线 (高 1.62m，帮助玩家建立肌肉记忆爆头线参照!)
    const backBoardMat = new THREE.MeshStandardMaterial({ color: 0x192231, roughness: 0.8 });
    const backBoard = new THREE.Mesh(new THREE.BoxGeometry(20, 4.2, 0.25), backBoardMat);
    backBoard.position.set(0, 2.4, -30.5);
    backBoard.receiveShadow = true;
    this.worldScene.add(backBoard);
    this.envMeshes.push(backBoard);

    const headshotRefLine = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.05, 0.28),
      new THREE.MeshBasicMaterial({ color: 0xff4655 })
    );
    headshotRefLine.position.set(0, 1.62, -30.48);
    this.worldScene.add(headshotRefLine);

    // 顶棚钢架横梁与发光 LED 灯带
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x0f141d, metalness: 0.5, roughness: 0.5 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x9beeff });
    for (let z = -2; z >= -28; z -= 6.5) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(28, 0.45, 0.55), beamMat);
      beam.position.set(0, 8.4, z);
      this.worldScene.add(beam);

      const led = new THREE.Mesh(new THREE.BoxGeometry(14, 0.08, 0.18), ledMat);
      led.position.set(0, 8.14, z);
      this.worldScene.add(led);
    }

    // 3. 玩家射击台半高护栏 (z = -1.4m)
    const boothMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.35 });
    const boothCounter = new THREE.Mesh(new THREE.BoxGeometry(13, 0.92, 0.55), boothMat);
    boothCounter.position.set(0, 0.46, -1.4);
    boothCounter.castShadow = true;
    boothCounter.receiveShadow = true;
    this.worldScene.add(boothCounter);
    this.envMeshes.push(boothCounter);

    const boothTrim = new THREE.Mesh(
      new THREE.BoxGeometry(13.04, 0.04, 0.58),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff })
    );
    boothTrim.position.set(0, 0.93, -1.4);
    this.worldScene.add(boothTrim);

    // 4. 场内 3D 战术掩体箱与高低差高台 (营造真实 FPS 空间视差与高低位架枪体验)
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x243247, roughness: 0.55, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.3 });

    const props = [
      // 左侧中距离掩体箱 (半身掩体效果)
      { x: -6.8, y: 0.65, z: -12.5, w: 1.8, h: 1.3, d: 1.8, mat: crateMat },
      // 右侧中距离双层高台 (机器人偶尔可站在高台上!)
      { x: 7.2, y: 0.7, z: -15.5, w: 3.0, h: 1.4, d: 2.6, mat: accentMat },
      // 远左高台
      { x: -5.8, y: 0.55, z: -22.0, w: 2.8, h: 1.1, d: 2.4, mat: accentMat },
      // 两侧立柱
      { x: -11.5, y: 4.5, z: -14, w: 1.1, h: 9.0, d: 1.1, mat: boothMat },
      { x: 11.5, y: 4.5, z: -14, w: 1.1, h: 9.0, d: 1.1, mat: boothMat },
      { x: -11.5, y: 4.5, z: -24, w: 1.1, h: 9.0, d: 1.1, mat: boothMat },
      { x: 11.5, y: 4.5, z: -24, w: 1.1, h: 9.0, d: 1.1, mat: boothMat }
    ];

    props.forEach((p) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), p.mat);
      box.position.set(p.x, p.y, p.z);
      box.castShadow = true;
      box.receiveShadow = true;
      this.worldScene.add(box);
      this.envMeshes.push(box);

      // 箱体荧光边条
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(p.w + 0.03, 0.04, p.d + 0.03),
        new THREE.MeshBasicMaterial({ color: 0x00f0ff })
      );
      edge.position.set(p.x, p.y + p.h * 0.5 - 0.05, p.z);
      this.worldScene.add(edge);
    });
  }

  // ==================== 第一人称 3D 持枪模型 (突击步枪 / 重型手枪) ====================
  rebuildWeaponViewmodel() {
    if (this.weaponRoot) {
      this.viewScene.remove(this.weaponRoot);
    }
    this.weaponRoot = new THREE.Group();
    this.weaponMeshGroup = new THREE.Group();
    this.weaponRoot.add(this.weaponMeshGroup);
    this.viewScene.add(this.weaponRoot);

    if (this.weaponStyle === 'none') {
      this.weaponRoot.visible = false;
      return;
    }
    this.weaponRoot.visible = true;

    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.72, roughness: 0.32 });
    const darkPolymer = new THREE.MeshStandardMaterial({ color: 0x11151c, metalness: 0.25, roughness: 0.68 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.2 });
    const neonCyan = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const neonRed = new THREE.MeshBasicMaterial({ color: 0xff4655 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });

    if (this.weaponStyle === 'rifle') {
      // 战术突击步枪 (Vandal / Phantom 科幻竞技风)
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.088, 0.44), gunMetal);
      receiver.position.set(0, 0, 0);
      this.weaponMeshGroup.add(receiver);

      const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.068, 0.32), darkPolymer);
      handguard.position.set(0, 0.005, -0.36);
      this.weaponMeshGroup.add(handguard);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 12), chromeMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.012, -0.58);
      this.weaponMeshGroup.add(barrel);

      const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.06), gunMetal);
      muzzleBrake.position.set(0, 0.012, -0.71);
      this.weaponMeshGroup.add(muzzleBrake);

      // 侧面荧光能量槽
      const sideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.071, 0.009, 0.34), neonCyan);
      sideStrip.position.set(0, 0.018, -0.14);
      this.weaponMeshGroup.add(sideStrip);

      // 全息瞄具框 (Holo Sight)
      const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.016, 0.09), darkPolymer);
      sightBase.position.set(0, 0.052, -0.05);
      this.weaponMeshGroup.add(sightBase);

      const sightL = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.042, 0.075), gunMetal);
      sightL.position.set(-0.021, 0.076, -0.05);
      const sightR = sightL.clone();
      sightR.position.x = 0.021;
      const sightTop = new THREE.Mesh(new THREE.BoxGeometry(0.049, 0.007, 0.075), gunMetal);
      sightTop.position.set(0, 0.096, -0.05);
      this.weaponMeshGroup.add(sightL, sightR, sightTop);

      const holoDot = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 8, 8), neonRed);
      holoDot.position.set(0, 0.076, -0.05);
      this.weaponMeshGroup.add(holoDot);

      // 弧形前倾弹匣 + 握把 + 枪托 + 战术手套护木托举手
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.19, 0.072), darkPolymer);
      mag.position.set(0, -0.12, -0.12);
      mag.rotation.x = 0.22;
      this.weaponMeshGroup.add(mag);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.13, 0.055), darkPolymer);
      grip.position.set(0, -0.095, 0.11);
      grip.rotation.x = -0.26;
      this.weaponMeshGroup.add(grip);

      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.34), gloveMat);
      forearm.position.set(-0.07, -0.08, -0.16);
      forearm.rotation.y = -0.24;
      forearm.rotation.x = 0.15;
      this.weaponMeshGroup.add(forearm);

      this.muzzleLocalPos = new THREE.Vector3(0, 0.012, -0.76);
      this.hipPos = new THREE.Vector3(0.24, -0.21, -0.44);
      this.adsPos = new THREE.Vector3(0.0, -0.076, -0.34);
    } else {
      // 重型手枪 (Sheriff / Deagle 风格)
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.056, 0.28), chromeMat);
      slide.position.set(0, 0.02, -0.06);
      this.weaponMeshGroup.add(slide);
      this.pistolSlide = slide;

      const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.032, 0.26), gunMetal);
      lowerFrame.position.set(0, -0.016, -0.05);
      this.weaponMeshGroup.add(lowerFrame);

      const accentLine = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.007, 0.21), neonRed);
      accentLine.position.set(0, 0.018, -0.07);
      this.weaponMeshGroup.add(accentLine);

      // 光纤机械准星照门
      const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.012, 0.014), darkPolymer);
      rearL.position.set(-0.012, 0.053, 0.06);
      const rearR = rearL.clone();
      rearR.position.x = 0.012;
      const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.013, 0.016), neonCyan);
      frontSight.position.set(0, 0.053, -0.185);
      this.weaponMeshGroup.add(rearL, rearR, frontSight);

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.058), darkPolymer);
      grip.position.set(0, -0.085, 0.045);
      grip.rotation.x = -0.25;
      this.weaponMeshGroup.add(grip);

      this.muzzleLocalPos = new THREE.Vector3(0, 0.022, -0.22);
      this.hipPos = new THREE.Vector3(0.20, -0.19, -0.38);
      this.adsPos = new THREE.Vector3(0.0, -0.053, -0.32);
    }

    // 3D 十字星型枪口火焰
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });
    this.muzzleFlashGroup = new THREE.Group();
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), flashMat);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), flashMat);
    p2.rotation.z = Math.PI / 2;
    const p3 = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), flashMat);
    p3.rotation.z = Math.PI / 4;
    this.muzzleFlashGroup.add(p1, p2, p3);
    this.muzzleFlashGroup.position.copy(this.muzzleLocalPos);
    this.muzzleFlashGroup.visible = false;
    this.weaponMeshGroup.add(this.muzzleFlashGroup);

    this.weaponRoot.position.copy(this.hipPos);
  }

  // ==================== 3D 目标生成 (战术机器人 Bot & 3D 空间球靶 Orb) ====================
  createBotEntity(pos, isTrackingBot = false) {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);
    group.rotation.y = Math.atan2(this.playerPos.x - pos.x, this.playerPos.z - pos.z);

    const armorMat = new THREE.MeshStandardMaterial({
      color: isTrackingBot ? 0x1e4268 : 0x2d3c52,
      emissive: isTrackingBot ? 0x061826 : 0x14080c,
      roughness: 0.4,
      metalness: 0.42
    });
    const darkJointMat = new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.7 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.5 });
    const visorMat = new THREE.MeshBasicMaterial({ color: 0xff4655 });
    const coreMat = new THREE.MeshBasicMaterial({ color: isTrackingBot ? 0x00f0ff : 0xff4655 });

    const targetObj = {
      type: 'bot',
      group,
      hp: 100,
      maxHp: 100,
      basePos: { ...pos },
      headLocalY: 1.56,
      visorMat,
      coreMat,
      armorMat,
      spawnScale: 0.05,
      flinch: 0,
      strafeVx: isTrackingBot ? 3.8 : 0,
      dirTimer: 0.9,
      onTarget: false
    };

    const tagHitbox = (mesh, zone) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { isTarget: true, targetRef: targetObj, zone };
      return mesh;
    };

    // 脚底全息投影底座圆环与接触阴影
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 20),
      new THREE.MeshBasicMaterial({ color: 0x04070c, transparent: true, opacity: 0.65 })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    group.add(shadowDisc);

    const holoRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    holoRing.rotation.x = -Math.PI / 2;
    holoRing.position.y = 0.02;
    group.add(holoRing);

    // 上半身受击摇摆节点
    const upperPivot = new THREE.Group();
    upperPivot.position.y = 0.78;
    group.add(upperPivot);
    targetObj.upperPivot = upperPivot;

    // 双腿 (0 ~ 0.78m)
    const legL = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.76, 0.18), darkJointMat), 'body');
    legL.position.set(-0.13, 0.38, 0);
    const legR = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.76, 0.18), darkJointMat), 'body');
    legR.position.set(0.13, 0.38, 0);
    group.add(legL, legR);

    // 装甲躯干胸甲 (0.78 ~ 1.38m)
    const torso = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.26), armorMat), 'body');
    torso.position.set(0, 0.30, 0);
    upperPivot.add(torso);

    // 胸口发光核心板
    const chestCore = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.275), coreMat), 'body');
    chestCore.position.set(0, 0.36, 0);
    upperPivot.add(chestCore);

    // 左右战术肩甲
    const shoulderL = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.22), armorMat), 'body');
    shoulderL.position.set(-0.32, 0.34, 0);
    const shoulderR = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.22), armorMat), 'body');
    shoulderR.position.set(0.32, 0.34, 0);
    upperPivot.add(shoulderL, shoulderR);

    // 颈部
    const neck = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 10), darkJointMat), 'body');
    neck.position.set(0, 0.63, 0);
    upperPivot.add(neck);

    // 3D 战术头盔与高对比发光护目镜 (精准爆头判定区! 中心高度 y = 0.78 + 0.78 = 1.56m)
    const head = tagHitbox(new THREE.Mesh(new THREE.SphereGeometry(0.155, 18, 16), headMat), 'head');
    head.position.set(0, 0.78, 0);
    upperPivot.add(head);

    const visor = tagHitbox(new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.075, 0.14), visorMat), 'head');
    visor.position.set(0, 0.79, 0.10);
    upperPivot.add(visor);

    this.worldScene.add(group);
    return targetObj;
  }

  createOrbEntity(pos, radius = 0.34, isTracking = false) {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);

    const mat = new THREE.MeshStandardMaterial({
      color: isTracking ? 0x00f0ff : 0xff4655,
      emissive: isTracking ? 0x004455 : 0x550c14,
      roughness: 0.2,
      metalness: 0.35
    });

    const targetObj = {
      type: 'orb',
      group,
      hp: 100,
      maxHp: 100,
      basePos: { ...pos },
      headLocalY: 0,
      orbMat: mat,
      spawnScale: 0.05,
      flinch: 0,
      strafeVx: isTracking ? 4.4 : 0,
      strafeVy: isTracking ? 1.2 : 0,
      dirTimer: 0.85,
      onTarget: false
    };

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 20), mat);
    sphere.castShadow = true;
    sphere.userData = { isTarget: true, targetRef: targetObj, zone: 'head' };
    group.add(sphere);

    // 地面投影圆盘，提供强烈的 3D 空间深度参照
    const groundShadow = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.1, 18),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.26 })
    );
    groundShadow.rotation.x = -Math.PI / 2;
    groundShadow.position.y = -pos.y + 0.015;
    group.add(groundShadow);
    targetObj.groundShadow = groundShadow;

    this.worldScene.add(group);
    return targetObj;
  }

  clearActiveTargets() {
    for (const t of this.activeTargets) {
      this.worldScene.remove(t.group);
    }
    this.activeTargets = [];
  }

  spawnPreviewScene() {
    this.clearActiveTargets();
    this.playerPos = { x: 0, y: 1.65, z: 2.2 };
    this.camYaw = 0;
    this.camPitch = -1.5;

    if (this.targetType === 'bot') {
      this.activeTargets.push(this.createBotEntity({ x: 0, y: 0, z: -11 }, false));
      this.activeTargets.push(this.createBotEntity({ x: -3.8, y: 0, z: -15 }, false));
      this.activeTargets.push(this.createBotEntity({ x: 4.2, y: 0, z: -17 }, false));
      this.activeTargets.forEach((t) => { t.spawnScale = 1; });
    } else {
      this.activeTargets.push(this.createOrbEntity({ x: 0, y: 1.6, z: -11 }, 0.36, false));
      this.activeTargets.push(this.createOrbEntity({ x: -3.5, y: 2.1, z: -14 }, 0.36, false));
      this.activeTargets.push(this.createOrbEntity({ x: 3.6, y: 1.3, z: -15 }, 0.36, false));
      this.activeTargets.forEach((t) => { t.spawnScale = 1; });
    }
  }

  spawnCombatTarget(replaceOnlyOne = false) {
    if (!replaceOnlyOne || this.mode === 'track') {
      this.clearActiveTargets();
    }

    if (this.mode === 'track') {
      if (this.targetType === 'bot') {
        this.activeTargets.push(this.createBotEntity({ x: 0, y: 0, z: -12.5 }, true));
      } else {
        this.activeTargets.push(this.createOrbEntity({ x: 0, y: 1.65, z: -12.5 }, 0.42, true));
      }
      return;
    }

    // 定点连杀模式同时保持 2 个立体假人在场，击杀一个立即在别处补齐，实现像真实 FPS 练枪房一样流畅连续拉枪
    const desiredCount = this.mode === 'flick' ? 2 : 1;
    while (this.activeTargets.length < desiredCount) {
      this.spawnOneStaticTarget();
    }
    this.targetSpawnTime = performance.now();
    this.flickStartYaw = this.camYaw;
    this.passedCurrentTarget = false;
  }

  spawnOneStaticTarget() {
    let x = 0;
    let y = 0;
    let z = -13;

    for (let attempt = 0; attempt < 18; attempt++) {
      if (this.mode === 'micro') {
        z = -(15.5 + Math.random() * 7.5);
        x = (Math.random() * 2 - 1) * 3.6;
        y = this.targetType === 'bot' ? 0 : (1.35 + Math.random() * 0.7);
      } else {
        const useHighPlatform = this.targetType === 'bot' && Math.random() < 0.18;
        if (useHighPlatform) {
          x = 6.4 + (Math.random() * 1.4);
          z = -15.4;
          y = 1.4;
        } else {
          z = -(8.5 + Math.random() * 11.5);
          const maxSpreadX = Math.min(7.2, Math.abs(z) * 0.44);
          x = (Math.random() * 2 - 1) * maxSpreadX;
          if (x < -5.2 && z < -11.5 && z > -14.5) x = -4.0;
          y = this.targetType === 'bot' ? 0 : (1.0 + Math.random() * 1.7);
        }
      }

      const aimY = this.targetType === 'bot' ? y + 1.56 : y;
      const targetYaw = this.computeWorldPointYaw({ x, y: aimY, z });
      const angFromCrosshair = Math.abs(targetYaw - this.camYaw);
      const minAng = this.mode === 'micro' ? 2.5 : 5.5;

      // 避免与场上已有假人重叠遮挡
      const tooCloseToExisting = this.activeTargets.some((other) => {
        const oYaw = this.computeWorldPointYaw({
          x: other.group.position.x,
          y: other.group.position.y + other.headLocalY,
          z: other.group.position.z
        });
        return Math.abs(oYaw - targetYaw) < 7.5;
      });

      if (angFromCrosshair >= minAng && !tooCloseToExisting) break;
    }

    const entity = this.targetType === 'bot'
      ? this.createBotEntity({ x, y, z }, false)
      : this.createOrbEntity({ x, y, z }, this.mode === 'micro' ? 0.24 : 0.36, false);

    this.activeTargets.push(entity);
  }

  // 计算空间 3D 点相对玩家眼睛的水平偏航角 (度，向右为正)
  computeWorldPointYaw(pt) {
    const dx = pt.x - this.playerPos.x;
    const dz = pt.z - this.playerPos.z; // 前方为 -Z
    return (Math.atan2(dx, -dz) * 180) / Math.PI;
  }

  // ==================== 音效合成 (枪声 + 护甲命中 + 清脆金属爆头叮声) ====================
  ensureAudio() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  playGunshotSound() {
    try {
      this.ensureAudio();
      if (!this.audioCtx) return;
      const ctx = this.audioCtx;
      const now = ctx.currentTime;

      // 白噪爆破瞬态 (模拟真实火药击发声)
      const bufSize = Math.floor(ctx.sampleRate * 0.08);
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.018));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(this.weaponStyle === 'pistol' ? 950 : 1250, now);
      filter.Q.setValueAtTime(0.9, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.16, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);

      // 低频枪膛冲击
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(this.weaponStyle === 'pistol' ? 190 : 155, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.065);
      oGain.gain.setValueAtTime(0.18, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } catch (_) {}
  }

  playHitSound(isHeadshot, isKill) {
    try {
      this.ensureAudio();
      if (!this.audioCtx) return;
      const ctx = this.audioCtx;
      const now = ctx.currentTime;

      if (isHeadshot) {
        // 经典 FPS 双频清脆头盔爆头 "叮!"
        [1320, 1980].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.018);
          g.gain.setValueAtTime(0.13, now + i * 0.018);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.16 + i * 0.02);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(now + i * 0.018);
          osc.stop(now + 0.18 + i * 0.02);
        });
      } else {
        // 护甲沉闷受击声
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(isKill ? 620 : 420, now);
        g.gain.setValueAtTime(0.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.07);
      }
    } catch (_) {}
  }

  // ==================== 输入事件与 1:1 真实视角控制 ====================
  bindEvents() {
    window.addEventListener('resize', () => this.handleResize());
    document.addEventListener('fullscreenchange', () => {
      this.handleResize();
      if (this.transitioningFullscreen) {
        setTimeout(() => { this.transitioningFullscreen = false; }, 450);
        if (this.running && document.fullscreenElement && !this.locked) {
          this.requestLock();
        }
      }
    });
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    document.addEventListener('pointerlockchange', () => {
      const isLocked = document.pointerLockElement === this.canvas;
      this.locked = isLocked;
      if (!isLocked) {
        this.isAds = false;
        this.mouseDownLeft = false;
        this.keys = { w: false, a: false, s: false, d: false };
        // 若是按 F 切换全屏导致的临时解锁，不中断当前轮次，倒计时自动暂停，点一下画面即无缝继续
        if (this.running && !this.transitioningFullscreen) {
          this.stop(true);
        }
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.running || !this.locked) return;

      // 开镜 ADS 时按 1:1 屏幕中心视距平滑缩放转角 (约 0.82x)
      const adsSensFactor = this.isAds ? 0.82 : 1.0;
      const dxDeg = e.movementX * this.sens * this.yaw * adsSensFactor;
      const dyDeg = e.movementY * this.sens * this.yaw * adsSensFactor;

      this.camYaw += dxDeg;
      this.camPitch = Math.max(-82, Math.min(82, this.camPitch - dyDeg));

      // 持枪惯性摇摆
      this.swayX = Math.max(-0.035, Math.min(0.035, this.swayX - dxDeg * 0.0018));
      this.swayY = Math.max(-0.025, Math.min(0.025, this.swayY + dyDeg * 0.0016));

      // 3D 过冲越界实时检测
      if (this.mode !== 'track' && this.activeTargets.length > 0) {
        const t = this.activeTargets[0];
        const aimPt = {
          x: t.group.position.x,
          y: t.group.position.y + t.headLocalY,
          z: t.group.position.z
        };
        const tYaw = this.computeWorldPointYaw(aimPt);
        const initVec = tYaw - this.flickStartYaw;
        const curDiff = tYaw - this.camYaw;
        if (Math.abs(initVec) > 2.2 && Math.sign(initVec) !== Math.sign(curDiff) && Math.abs(curDiff) > 1.8) {
          this.passedCurrentTarget = true;
        }
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.running) return;
      if (!this.locked) {
        this.requestLock();
        return;
      }
      if (e.button === 2) {
        this.isAds = true;
        return;
      }
      if (e.button === 0) {
        this.mouseDownLeft = true;
        this.fireWeapon();
        this.autoFireCooldown = this.weaponStyle === 'pistol' ? 0.24 : 0.105;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.isAds = false;
      if (e.button === 0) this.mouseDownLeft = false;
    });

    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        e.preventDefault();
        this.toggleFullscreen();
        return;
      }
      if (!this.locked) return;
      if (k === 'w') this.keys.w = true;
      if (k === 'a') this.keys.a = true;
      if (k === 's') this.keys.s = true;
      if (k === 'd') this.keys.d = true;
      if (k === 'r' && this.reloadTimer <= 0) {
        this.reloadTimer = 0.65;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.onGround) {
          this.playerVel.y = 4.6;
          this.onGround = false;
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'w') this.keys.w = false;
      if (k === 'a') this.keys.a = false;
      if (k === 's') this.keys.s = false;
      if (k === 'd') this.keys.d = false;
    });
  }

  handleResize() {
    const stage = this.canvas.parentElement;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const w = Math.max(480, Math.floor(rect.width));
    const h = Math.max(300, Math.floor(rect.height));

    this.renderer.setSize(w, h, false);
    if (this.hudCanvas) {
      this.hudCanvas.width = w;
      this.hudCanvas.height = h;
    }
    this.updateCameraProjection(w / h);
    if (!this.running) this.renderFrame(0.016);
  }

  updateCameraProjection(aspectOverride) {
    const w = this.hudCanvas ? this.hudCanvas.width : 1280;
    const h = this.hudCanvas ? this.hudCanvas.height : 640;
    const aspect = aspectOverride || (w / Math.max(1, h));

    // 将游戏 16:9 水平 HFOV 精确换算为 Three.js 垂直 VFOV，保证屏幕像素焦距与真实 FPS 游戏完全一致
    const effectiveHfov = this.fovDeg / (1 + this.adsBlend * 0.22);
    const halfHRad = ((effectiveHfov * 0.5) * Math.PI) / 180;
    const vFovRad = 2 * Math.atan(Math.tan(halfHRad) / (16 / 9));
    const vFovDeg = (vFovRad * 180) / Math.PI;

    this.worldCamera.aspect = aspect;
    this.worldCamera.fov = vFovDeg;
    this.worldCamera.updateProjectionMatrix();

    this.viewCamera.aspect = aspect;
    this.viewCamera.updateProjectionMatrix();
  }

  // ==================== 射击、3D 射线检测、曳光弹与弹孔特效 ====================
  fireWeapon() {
    this.playGunshotSound();

    // 武器后坐视觉冲击 (保持真实鼠标瞄准角不被随机污染，确保寻敏数据绝对客观)
    this.recoilKick = this.weaponStyle === 'pistol' ? 0.065 : 0.042;
    this.recoilPitchVis = this.weaponStyle === 'pistol' ? 0.14 : 0.055;
    this.muzzleFlashTimer = 0.038;

    // 屏幕中心正前方发射 3D 射线
    this.raycaster.setFromCamera({ x: 0, y: 0 }, this.worldCamera);

    const targetMeshes = [];
    this.activeTargets.forEach((t) => {
      t.group.traverse((child) => {
        if (child.isMesh && child.userData && child.userData.isTarget) {
          targetMeshes.push(child);
        }
      });
    });

    const hitCandidates = [...targetMeshes, ...this.envMeshes];
    const intersects = this.raycaster.intersectObjects(hitCandidates, false);

    let impactPoint = new THREE.Vector3();
    this.raycaster.ray.at(38, impactPoint);

    const isTrackMode = this.mode === 'track';
    if (!isTrackMode) {
      this.shots += 1;
    }

    if (intersects.length > 0) {
      const firstHit = intersects[0];
      impactPoint.copy(firstHit.point);

      if (firstHit.object.userData && firstHit.object.userData.isTarget) {
        this.processTargetHit(firstHit.object.userData.targetRef, firstHit.object.userData.zone, impactPoint);
      } else {
        // 命中墙面/地面/掩体箱：留下 3D 弹孔与金属火花，并在非跟枪模式下判定过冲/欠冲
        this.spawnBulletDecal(firstHit.point, firstHit.face ? firstHit.face.normal : null, firstHit.object);
        this.spawnImpactSparks(firstHit.point, 0x94a3b8, 7);
        if (!isTrackMode) {
          this.recordMissFlickBias();
        }
      }
    } else if (!isTrackMode) {
      this.recordMissFlickBias();
    }

    this.spawnBulletTracer(impactPoint);
  }

  processTargetHit(target, zone, hitPoint) {
    const isHead = zone === 'head';
    this.hitmarkerTimer = 0.14;
    this.hitmarkerHeadshot = isHead;

    if (this.mode === 'track') {
      // 跟枪模式下连发命中给予爽快爆头/命中音效与火花反馈
      this.playHitSound(isHead, false);
      this.spawnImpactSparks(hitPoint, isHead ? 0xffd166 : 0x00f0ff, isHead ? 10 : 5);
      return;
    }

    this.hits += 1;
    if (isHead) this.headshots += 1;

    const dmg = isHead ? 160 : (this.weaponStyle === 'pistol' ? 55 : 50);
    target.hp = Math.max(0, target.hp - dmg);
    target.flinch = 0.22;

    const isKill = target.hp <= 0;
    this.playHitSound(isHead, isKill);
    this.spawnImpactSparks(hitPoint, isHead ? 0xffbe0b : 0x00f0ff, isHead ? 18 : 9);

    this.floatingPopups.push({
      worldPos: hitPoint.clone().add(new THREE.Vector3(0, 0.18, 0)),
      text: isHead ? `${dmg} HEADSHOT!` : `-${dmg}`,
      isHead,
      life: 0.65,
      maxLife: 0.65
    });

    if (isKill) {
      this.kills += 1;
      const ttk = performance.now() - this.targetSpawnTime;
      this.ttkList.push(ttk);
      if (this.passedCurrentTarget) {
        this.overFlicks += 1;
      }
      const idx = this.activeTargets.indexOf(target);
      if (idx !== -1) {
        this.worldScene.remove(target.group);
        this.activeTargets.splice(idx, 1);
      }
      this.spawnCombatTarget(true);
    }
  }

  recordMissFlickBias() {
    if (this.activeTargets.length === 0) return;
    // 取离当前准星偏航角最近的那个目标来判定本次点射是甩过头(过冲)还是没拉到(欠冲)
    let nearestTarget = this.activeTargets[0];
    let minYawDist = Infinity;
    for (const cand of this.activeTargets) {
      const cy = this.computeWorldPointYaw({
        x: cand.group.position.x,
        y: cand.group.position.y + cand.headLocalY,
        z: cand.group.position.z
      });
      const d = Math.abs(cy - this.camYaw);
      if (d < minYawDist) {
        minYawDist = d;
        nearestTarget = cand;
      }
    }

    const aimPt = {
      x: nearestTarget.group.position.x,
      y: nearestTarget.group.position.y + nearestTarget.headLocalY,
      z: nearestTarget.group.position.z
    };
    const targetYaw = this.computeWorldPointYaw(aimPt);
    const initVec = targetYaw - this.flickStartYaw;
    const moveVec = this.camYaw - this.flickStartYaw;

    if (Math.abs(initVec) > 1.5) {
      if (Math.sign(moveVec) === Math.sign(initVec) && Math.abs(moveVec) > Math.abs(initVec)) {
        this.overFlicks += 1;
      } else {
        this.underFlicks += 1;
      }
    }
  }

  spawnBulletTracer(endWorldPos) {
    // 计算枪口在主世界空间中的近似起点
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.worldCamera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.worldCamera.quaternion);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.worldCamera.quaternion);

    const sideOffset = this.weaponStyle === 'none' ? 0 : (1 - this.adsBlend) * 0.18;
    const downOffset = this.weaponStyle === 'none' ? -0.06 : -0.11 + this.adsBlend * 0.04;

    const startPos = this.worldCamera.position.clone()
      .addScaledVector(right, sideOffset)
      .addScaledVector(up, downOffset)
      .addScaledVector(forward, 0.55);

    const geom = new THREE.BufferGeometry().setFromPoints([startPos, endWorldPos]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.88
    });
    const line = new THREE.Line(geom, mat);
    this.worldScene.add(line);
    this.tracers.push({ line, mat, geom, life: 0.075, maxLife: 0.075 });
  }

  spawnBulletDecal(point, localNormal, hitObj) {
    if (!localNormal) return;
    const worldNormal = localNormal.clone().transformDirection(hitObj.matrixWorld).normalize();
    const decalMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.045, 10),
      new THREE.MeshBasicMaterial({ color: 0x05070a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    decalMesh.position.copy(point).addScaledVector(worldNormal, 0.012);
    decalMesh.lookAt(point.clone().add(worldNormal));
    this.worldScene.add(decalMesh);
    this.decals.push(decalMesh);
    if (this.decals.length > 45) {
      const oldest = this.decals.shift();
      this.worldScene.remove(oldest);
      oldest.geometry.dispose();
    }
  }

  spawnImpactSparks(origin, hexColor, count = 10) {
    const geom = new THREE.BoxGeometry(0.032, 0.032, 0.032);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(geom, mat);
      m.position.copy(origin);
      this.worldScene.add(m);
      this.sparks.push({
        mesh: m,
        mat,
        vx: (Math.random() - 0.5) * 5.2,
        vy: 1.0 + Math.random() * 4.2,
        vz: (Math.random() - 0.5) * 5.2,
        life: 0.28 + Math.random() * 0.14,
        maxLife: 0.42
      });
    }
  }

  // ==================== 生命周期控制 ====================
  requestLock() {
    const c = this.canvas;
    if (!c.requestPointerLock) return;
    const fallback = () => {
      this.supportsUnadjusted = false;
      try {
        const p2 = c.requestPointerLock();
        if (p2 && typeof p2.catch === 'function') p2.catch(() => {});
      } catch (_) {}
    };
    if (!this.supportsUnadjusted) {
      fallback();
      return;
    }
    try {
      // 优先请求原始鼠标输入；若浏览器/驱动不支持则记录并自动回退普通锁定
      const p = c.requestPointerLock({ unadjustedMovement: true });
      if (p && typeof p.catch === 'function') p.catch(fallback);
    } catch (_) {
      fallback();
    }
  }

  toggleFullscreen() {
    const rootEl = document.documentElement;
    this.transitioningFullscreen = true;
    if (!document.fullscreenElement) {
      return rootEl.requestFullscreen().catch(() => {
        this.transitioningFullscreen = false;
      });
    } else {
      return document.exitFullscreen().catch(() => {
        this.transitioningFullscreen = false;
      });
    }
  }

  start(withFullscreen = false) {
    this.handleResize();
    this.resetStats();
    this.playerPos = { x: 0, y: 1.65, z: 2.2 };
    this.playerVel = { x: 0, y: 0, z: 0 };
    this.onGround = true;
    this.camYaw = 0;
    this.camPitch = 0;
    this.isAds = false;
    this.adsBlend = 0;
    this.timeLeft = this.freeMode ? 0 : this.duration;
    this.floatingPopups = [];
    this.running = true;

    this.spawnCombatTarget();

    // 关键修复：先同步调用 requestLock()，再在同一点击事件内同步调用 requestFullscreen()！
    // 原因：Chrome/Edge 的 requestFullscreen() 会消耗掉用户点击手势，若等全屏 .then() 异步回调里再锁鼠标会被浏览器拦截。
    this.requestLock();

    if (withFullscreen && !document.fullscreenElement) {
      this.transitioningFullscreen = true;
      document.documentElement.requestFullscreen()
        .then(() => {
          this.handleResize();
          if (this.running && !this.locked) this.requestLock();
          setTimeout(() => { this.transitioningFullscreen = false; }, 600);
        })
        .catch(() => {
          this.transitioningFullscreen = false;
        });
    }

    this.lastFrameTime = performance.now();
    if (this.callbacks.onStart) this.callbacks.onStart();
    this.loop(this.lastFrameTime);
  }

  stop(aborted = false) {
    if (!this.running) return;
    this.running = false;
    this.locked = false;
    this.transitioningFullscreen = false;
    this.mouseDownLeft = false;
    this.isAds = false;
    this.keys = { w: false, a: false, s: false, d: false };
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch (_) {}
    }

    const summary = this.buildSummary(aborted);
    this.spawnPreviewScene();
    this.renderFrame(0.016);
    if (this.callbacks.onFinish) this.callbacks.onFinish(summary);
  }

  buildSummary(aborted) {
    let accuracy = 0;
    let avgTtk = 0;
    let score = this.kills;
    const hsRate = this.hits > 0 ? Math.round((this.headshots / this.hits) * 100) : 0;

    if (this.mode === 'track') {
      accuracy = this.trackTimeTotal > 0 ? (this.trackTimeOnTarget / this.trackTimeTotal) * 100 : 0;
      score = Math.round(accuracy * 10);
    } else {
      accuracy = this.shots > 0 ? (this.hits / this.shots) * 100 : 0;
      avgTtk = this.ttkList.length > 0
        ? Math.round(this.ttkList.reduce((a, b) => a + b, 0) / this.ttkList.length)
        : 0;
    }

    let biasLabel = '急停均衡';
    let biasCode = 'balanced';
    const totalMissBias = this.overFlicks + this.underFlicks;
    if (this.mode === 'track') {
      if (accuracy >= 62) biasLabel = '锁头丝滑';
      else if (accuracy >= 42) biasLabel = '跟枪稳定';
      else biasLabel = '变向滞后';
    } else if (totalMissBias >= 2) {
      if (this.overFlicks > this.underFlicks * 1.35) {
        biasLabel = '偏过冲 (建议降敏)';
        biasCode = 'over';
      } else if (this.underFlicks > this.overFlicks * 1.35) {
        biasLabel = '偏欠冲 (建议升敏)';
        biasCode = 'under';
      }
    }

    return {
      aborted,
      mode: this.mode,
      sens: this.sens,
      hits: this.mode === 'track' ? score : this.kills,
      rawHits: this.hits,
      kills: this.kills,
      headshots: this.headshots,
      hsRate,
      shots: this.shots,
      score,
      accuracy: Number(accuracy.toFixed(1)),
      avgTtk,
      overFlicks: this.overFlicks,
      underFlicks: this.underFlicks,
      biasLabel,
      biasCode
    };
  }

  // ==================== 物理步进更新 (玩家 WASD 走位急停 + 假人横移 + 动效衰减) ====================
  update(dt) {
    if (!this.locked) return;
    if (this.freeMode) {
      this.timeLeft += dt;
    } else {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.stop(false);
        return;
      }
    }

    // 1. 玩家 WASD 第一人称走位与高摩擦急停 (Counter-Strafe Feel)
    const yawRad = (this.camYaw * Math.PI) / 180;
    const forwardX = Math.sin(yawRad);
    const forwardZ = -Math.cos(yawRad);
    const rightX = Math.cos(yawRad);
    const rightZ = Math.sin(yawRad);

    let wishX = 0;
    let wishZ = 0;
    if (this.keys.w) { wishX += forwardX; wishZ += forwardZ; }
    if (this.keys.s) { wishX -= forwardX; wishZ -= forwardZ; }
    if (this.keys.d) { wishX += rightX; wishZ += rightZ; }
    if (this.keys.a) { wishX -= rightX; wishZ -= rightZ; }

    const wishLen = Math.hypot(wishX, wishZ);
    const maxWalkSpeed = this.isAds ? 3.2 : 5.2;
    if (wishLen > 0.001) {
      wishX = (wishX / wishLen) * maxWalkSpeed;
      wishZ = (wishZ / wishLen) * maxWalkSpeed;
    }

    const accel = 16;
    this.playerVel.x += (wishX - this.playerVel.x) * Math.min(1, accel * dt);
    this.playerVel.z += (wishZ - this.playerVel.z) * Math.min(1, accel * dt);

    // 跳跃重力
    if (!this.onGround) {
      this.playerVel.y -= 13.5 * dt;
      this.playerPos.y += this.playerVel.y * dt;
      if (this.playerPos.y <= 1.65) {
        this.playerPos.y = 1.65;
        this.playerVel.y = 0;
        this.onGround = true;
      }
    }

    // 限制在射击台安全活动区 (x: -5.8 ~ 5.8, z: -0.6 ~ 5.2)
    this.playerPos.x = Math.max(-5.8, Math.min(5.8, this.playerPos.x + this.playerVel.x * dt));
    this.playerPos.z = Math.max(-0.6, Math.min(5.2, this.playerPos.z + this.playerVel.z * dt));

    // 步枪按住左键全自动连发
    if (this.mouseDownLeft && this.locked && this.weaponStyle !== 'pistol') {
      this.autoFireCooldown -= dt;
      if (this.autoFireCooldown <= 0) {
        this.fireWeapon();
        this.autoFireCooldown = 0.105;
      }
    }

    // 2. 目标状态与跟枪横移 AI (模拟真实玩家 A-D-A-D 急停变向走位)
    for (const t of this.activeTargets) {
      t.spawnScale = Math.min(1, t.spawnScale + dt * 9.5);
      t.group.scale.setScalar(t.spawnScale);
      if (t.type === 'bot') {
        t.group.rotation.y = Math.atan2(
          this.playerPos.x - t.group.position.x,
          this.playerPos.z - t.group.position.z
        );
      }

      if (t.flinch > 0) {
        t.flinch = Math.max(0, t.flinch - dt * 1.4);
        if (t.upperPivot) t.upperPivot.rotation.x = -t.flinch * 0.85;
      }

      if (this.mode === 'track') {
        t.dirTimer -= dt;
        if (t.dirTimer <= 0) {
          t.dirTimer = 0.55 + Math.random() * 0.95;
          const spd = 3.2 + Math.random() * 2.4;
          t.strafeVx = (Math.random() < 0.5 ? -1 : 1) * spd;
          if (t.type === 'orb') t.strafeVy = (Math.random() * 2 - 1) * 1.6;
        }

        t.group.position.x += t.strafeVx * dt;
        if (t.group.position.x > 6.2 || t.group.position.x < -6.2) {
          t.strafeVx *= -1;
          t.group.position.x = Math.max(-6.2, Math.min(6.2, t.group.position.x));
        }

        if (t.type === 'orb') {
          t.group.position.y += (t.strafeVy || 0) * dt;
          if (t.group.position.y < 1.0 || t.group.position.y > 2.8) {
            t.strafeVy *= -1;
            t.group.position.y = Math.max(1.0, Math.min(2.8, t.group.position.y));
          }
          if (t.groundShadow) t.groundShadow.position.y = -t.group.position.y + 0.015;
        } else if (t.upperPivot) {
          // 假人横移时身体自然微倾
          t.upperPivot.rotation.z = -t.strafeVx * 0.025;
        }

        // 实时射线检测准星是否锁定跟枪假人/球体
        this.raycaster.setFromCamera({ x: 0, y: 0 }, this.worldCamera);
        const meshes = [];
        t.group.traverse((c) => { if (c.isMesh && c.userData && c.userData.isTarget) meshes.push(c); });
        const hit = this.raycaster.intersectObjects(meshes, false);
        t.onTarget = hit.length > 0;

        this.trackTimeTotal += dt;
        if (t.onTarget) {
          this.trackTimeOnTarget += dt;
        }

        if (t.type === 'bot') {
          t.visorMat.color.setHex(t.onTarget ? 0x10b981 : 0xff4655);
          t.coreMat.color.setHex(t.onTarget ? 0x10b981 : 0x00f0ff);
        } else if (t.orbMat) {
          t.orbMat.color.setHex(t.onTarget ? 0x10b981 : 0x00f0ff);
        }
      }
    }

    if (this.callbacks.onTick) {
      const live = this.buildSummary(false);
      this.callbacks.onTick({
        timeLeft: this.timeLeft,
        ...live
      });
    }
  }

  updateVisualEffects(dt) {
    // ADS 平滑插值
    const targetAds = this.isAds ? 1 : 0;
    const prevAds = this.adsBlend;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 15);
    if (Math.abs(this.adsBlend - prevAds) > 0.0005) {
      this.updateCameraProjection();
    }

    // 摄像机同步位置与旋转 (向右 camYaw 为负 Y 欧拉旋转)
    this.worldCamera.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    this.worldCamera.rotation.y = -(this.camYaw * Math.PI) / 180;
    this.worldCamera.rotation.x = (this.camPitch * Math.PI) / 180;

    // 武器后坐、走位呼吸摆动与检视换弹动画
    this.recoilKick = Math.max(0, this.recoilKick - dt * 0.34);
    this.recoilPitchVis = Math.max(0, this.recoilPitchVis - dt * 0.75);
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 11);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 11);

    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (moveSpeed > 0.25 && this.onGround) {
      this.walkBobPhase += dt * (7 + moveSpeed * 0.85);
    } else {
      this.walkBobPhase += dt * 1.6;
    }

    if (this.weaponRoot && this.weaponStyle !== 'none') {
      const bobAmp = moveSpeed > 0.25 && this.onGround ? 0.009 * (1 - this.adsBlend * 0.7) : 0.0018;
      const bobX = Math.cos(this.walkBobPhase * 0.5) * bobAmp;
      const bobY = Math.abs(Math.sin(this.walkBobPhase)) * bobAmp;

      const baseX = this.hipPos.x + (this.adsPos.x - this.hipPos.x) * this.adsBlend;
      const baseY = this.hipPos.y + (this.adsPos.y - this.hipPos.y) * this.adsBlend;
      const baseZ = this.hipPos.z + (this.adsPos.z - this.hipPos.z) * this.adsBlend;

      this.weaponRoot.position.set(
        baseX + this.swayX + bobX,
        baseY + this.swayY - bobY,
        baseZ + this.recoilKick
      );

      let reloadRoll = 0;
      let reloadPitch = 0;
      if (this.reloadTimer > 0) {
        this.reloadTimer = Math.max(0, this.reloadTimer - dt);
        const p = 1 - this.reloadTimer / 0.65;
        reloadRoll = Math.sin(p * Math.PI) * 0.55;
        reloadPitch = -Math.sin(p * Math.PI) * 0.35;
      }

      this.weaponRoot.rotation.set(
        this.recoilPitchVis + reloadPitch + this.swayY * 1.8,
        this.swayX * 2.2,
        reloadRoll - this.swayX * 1.5
      );

      if (this.pistolSlide) {
        this.pistolSlide.position.z = -0.06 + this.recoilKick * 0.9;
      }
    }

    // 枪口火光闪烁
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashGroup) {
        this.muzzleFlashGroup.visible = true;
        this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
      }
      this.viewMuzzleLight.intensity = 2.4;
      this.worldMuzzleLight.position.copy(this.worldCamera.position);
      this.worldMuzzleLight.intensity = 1.6;
    } else {
      if (this.muzzleFlashGroup) this.muzzleFlashGroup.visible = false;
      this.viewMuzzleLight.intensity = 0;
      this.worldMuzzleLight.intensity = 0;
    }

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    }

    // 曳光弹消散
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      tr.mat.opacity = Math.max(0, (tr.life / tr.maxLife) * 0.85);
      if (tr.life <= 0) {
        this.worldScene.remove(tr.line);
        tr.geom.dispose();
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // 火花粒子重力抛物线
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.vy -= 12 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      sp.life -= dt;
      sp.mat.opacity = Math.max(0, sp.life / sp.maxLife);
      if (sp.life <= 0) {
        this.worldScene.remove(sp.mesh);
        sp.mat.dispose();
        this.sparks.splice(i, 1);
      }
    }

    // 3D 浮动伤害跳字
    for (let i = this.floatingPopups.length - 1; i >= 0; i--) {
      const fp = this.floatingPopups[i];
      fp.worldPos.y += dt * 0.85;
      fp.life -= dt;
      if (fp.life <= 0) this.floatingPopups.splice(i, 1);
    }
  }

  // ==================== 渲染管线 (3D 世界 + 第一人称枪模叠加 + 2D 战术 HUD) ====================
  project3DTo2D(worldVec) {
    const v = worldVec.clone().project(this.worldCamera);
    if (v.z > 1) return null; // 在摄像机背面
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h
    };
  }

  renderHudOverlay() {
    if (!this.hudCtx || !this.hudCanvas) return;
    const ctx = this.hudCtx;
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // 1. 绘制受伤战术假人的 3D 投影悬浮血条
    if (this.mode !== 'track') {
      for (const t of this.activeTargets) {
        if (t.type === 'bot' && t.hp < t.maxHp && t.hp > 0) {
          const headTop = new THREE.Vector3(
            t.group.position.x,
            t.group.position.y + 1.86,
            t.group.position.z
          );
          const sc = this.project3DTo2D(headTop);
          if (sc) {
            const bw = 54;
            const bh = 6;
            ctx.fillStyle = 'rgba(8, 12, 18, 0.8)';
            ctx.fillRect(sc.x - bw / 2 - 1, sc.y - 1, bw + 2, bh + 2);
            ctx.fillStyle = '#ff4655';
            ctx.fillRect(sc.x - bw / 2, sc.y, bw * (t.hp / t.maxHp), bh);
          }
        }
      }
    }

    // 2. 绘制 3D 空间浮动伤害/爆头跳字
    for (const fp of this.floatingPopups) {
      const sc = this.project3DTo2D(fp.worldPos);
      if (!sc) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, fp.life / fp.maxLife);
      ctx.font = fp.isHead ? '800 15px JetBrains Mono, monospace' : '700 13px JetBrains Mono, monospace';
      ctx.fillStyle = fp.isHead ? '#ffd166' : '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.fillText(fp.text, sc.x, sc.y);
      ctx.restore();
    }

    // 3. 右上角实时移动急停状态指示器 (避开顶部悬浮栏高度)
    if (this.running) {
      const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
      const isCounterStrafed = speed < 0.45 && this.onGround;
      ctx.save();
      ctx.font = '600 12px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillStyle = !this.locked ? '#00f0ff' : (isCounterStrafed ? '#10b981' : '#f59e0b');
      const statusText = !this.locked
        ? '⚡ 点击画面锁定准星继续当前轮次'
        : (isCounterStrafed ? '● 急停稳定 (精准首发)' : '◌ 移动中 (练习急停定位)');
      ctx.fillText(statusText, w - 20, 68);
      ctx.restore();
    }

    const cx = w * 0.5;
    const cy = h * 0.5;

    // 4. 命中反馈叉号 (Hitmarker: 身体白色单叉 / 爆头金红双叉!)
    if (this.hitmarkerTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.hitmarkerTimer / 0.1);
      ctx.strokeStyle = this.hitmarkerHeadshot ? '#ffbe0b' : '#ffffff';
      ctx.lineWidth = this.hitmarkerHeadshot ? 2.4 : 1.8;
      const inner = 6;
      const outer = this.hitmarkerHeadshot ? 14 : 11;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(cx + sx * inner, cy + sy * inner);
        ctx.lineTo(cx + sx * outer, cy + sy * outer);
        ctx.stroke();
      });
      ctx.restore();
    }

    // 5. 中心竞技准星 (带轻微移动动态扩散)
    this.drawCrosshair(cx, cy);
  }

  drawCrosshair(cx, cy) {
    const ctx = this.hudCtx;
    const moveSpread = Math.min(5, Math.hypot(this.playerVel.x, this.playerVel.z) * 0.65);

    ctx.save();
    ctx.strokeStyle = this.crosshairColor;
    ctx.fillStyle = this.crosshairColor;
    ctx.lineWidth = 2;

    if (this.crosshairStyle === 'dot') {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.crosshairStyle === 'circle') {
      ctx.beginPath();
      ctx.arc(cx, cy, 7.5 + moveSpread, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const gap = 3.5 + moveSpread + this.recoilKick * 35;
      const len = 7.5;
      // 黑色描边增强任何光照背景下的清晰度
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 3.6;
      this.strokeCrossLines(ctx, cx, cy, gap, len);

      ctx.strokeStyle = this.crosshairColor;
      ctx.lineWidth = 1.8;
      this.strokeCrossLines(ctx, cx, cy, gap, len);
    }
    ctx.restore();
  }

  strokeCrossLines(ctx, cx, cy, gap, len) {
    ctx.beginPath();
    ctx.moveTo(cx - gap - len, cy);
    ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy);
    ctx.lineTo(cx + gap + len, cy);
    ctx.moveTo(cx, cy - gap - len);
    ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap);
    ctx.lineTo(cx, cy + gap + len);
    ctx.stroke();
  }

  renderFrame(dt) {
    this.updateVisualEffects(dt);

    this.renderer.clear();
    this.renderer.render(this.worldScene, this.worldCamera);
    this.renderer.clearDepth();
    this.renderer.render(this.viewScene, this.viewCamera);

    this.renderHudOverlay();
  }

  loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.update(dt);
    if (this.running) {
      this.renderFrame(dt);
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }
  }
}
