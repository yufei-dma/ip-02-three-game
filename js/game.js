/**
 * 拾光 · Lantern Run
 * ------------------------------------------------------------------
 * 一个可以用键盘完整玩一局的 Three.js 小游戏。
 *
 * 文件分为五块，从上到下依次是：
 *   1. CONFIG   所有可调参数（想改手感、配色、难度，只改这里）
 *   2. 渲染基础  渲染器 / 场景 / 相机 / 光照
 *   3. 场景搭建  石台、岩石、光点、星空、远景浮岛
 *   4. 游戏逻辑  输入、移动、碰撞、拾取、计时、胜负、重开
 *   5. 界面与音效 HUD、覆盖层、蜂鸣音
 * ------------------------------------------------------------------
 */

import * as THREE from './three.module.js';
import { OrbitControls } from './addons/controls/OrbitControls.js';

/* ==================================================================
   1. CONFIG —— 参数集中区
   ================================================================== */
const CONFIG = {
  // 关卡
  platformRadius: 9,        // 石台半径，走出这个范围就坠落
  roundTime: 60,            // 一局时长（秒）
  orbCount: 8,              // 光点数量
  orbHeight: 1.05,          // 光点悬浮高度

  // 玩家移动手感
  playerRadius: 0.34,
  maxSpeed: 6.2,
  accel: 12,                // 越大越"跟手"，越小越滑

  // 相机
  camera: {
    fov: 46,
    start: [0, 8.8, 16.5],
    minDistance: 7,
    maxDistance: 26,
    minPolar: 0.22,
    maxPolar: 1.42,
    follow: 7.5,            // 相机跟随玩家的平滑度
  },

  // 配色（与作品集同一套：墨蓝 / 米白 / 朱红 / 赭金 / 灰蓝）
  color: {
    skyTop: '#070d14',
    skyBottom: '#16283a',
    fog: 0x0a1119,
    stone: 0x252c36,
    stoneInner: 0x2f3843,
    rock: 0x333c49,
    gold: 0xffd27a,
    ember: 0xffb347,
    water: 0x6f93ad,
  },

  // 光点的固定出生点（用极坐标写，方便控制分布；都是够得着的位置）
  orbSpawns: [
    { angle: 0.35, dist: 5.6 },
    { angle: 1.15, dist: 7.1 },
    { angle: 1.95, dist: 4.3 },
    { angle: 2.85, dist: 6.6 },
    { angle: 3.55, dist: 7.4 },
    { angle: 4.30, dist: 3.9 },
    { angle: 5.10, dist: 6.2 },
    { angle: 5.85, dist: 7.0 },
  ],

  // 岩石（障碍）：x/z 为圆心，r 为半径
  rocks: [
    { x: 3.1, z: 2.4, r: 1.05, h: 1.5 },
    { x: -3.7, z: 1.9, r: 0.85, h: 1.1 },
    { x: -1.2, z: -4.6, r: 1.2, h: 1.9 },
    { x: 4.6, z: -3.0, r: 0.95, h: 1.3 },
    { x: -5.5, z: -2.2, r: 0.7, h: 0.9 },
    { x: 0.6, z: 5.4, r: 0.8, h: 1.0 },
  ],
};

/* ==================================================================
   2. 渲染基础
   ================================================================== */
let renderer, scene, camera, controls, clock;
let platformGroup;

const state = {
  phase: 'ready',   // ready | playing | falling | won | lost
  score: 0,
  timeLeft: CONFIG.roundTime,
  elapsed: 0,
  fallTimer: 0,
};

const keys = new Set();
const player = {
  group: null,
  light: null,
  halo: null,
  velocity: new THREE.Vector3(),
  radius: CONFIG.playerRadius,
};

const orbs = [];        // 场上还没被拾取的光点
const fadingOrbs = [];  // 正在消失的光点（做动画用）
const followTarget = new THREE.Vector3(0, 0.4, 0);

/* ---------- 初始化 ---------- */
function init() {
  clock = new THREE.Clock();

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('app').prepend(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = makeSkyTexture();
  scene.fog = new THREE.FogExp2(CONFIG.color.fog, 0.012);

  camera = new THREE.PerspectiveCamera(
    CONFIG.camera.fov,
    window.innerWidth / window.innerHeight,
    0.1,
    300
  );
  camera.position.fromArray(CONFIG.camera.start);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.4, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.6;
  controls.minDistance = CONFIG.camera.minDistance;
  controls.maxDistance = CONFIG.camera.maxDistance;
  controls.minPolarAngle = CONFIG.camera.minPolar;
  controls.maxPolarAngle = CONFIG.camera.maxPolar;
  controls.update();

  createLights();
  createPlatform();
  createPlayer();
  createBackground();
  spawnOrbs();

  bindUI();
  bindInput();

  window.addEventListener('resize', onWindowResize);

  document.getElementById('score-total').textContent = '/ ' + CONFIG.orbCount;
  updateHUD();

  renderer.setAnimationLoop(animate);
}

/* ---------- 天空渐变（用画布生成纹理，不额外加载图片） ---------- */
function makeSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, CONFIG.color.skyTop);
  grad.addColorStop(0.62, '#0d1a26');
  grad.addColorStop(1, CONFIG.color.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 512);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ---------- 光照：半球光打底 + 主光投影 + 冷调轮廓光 ---------- */
function createLights() {
  scene.add(new THREE.HemisphereLight(0x7fa6cc, 0x10161c, 0.42));

  const keyLight = new THREE.DirectionalLight(0xfff0d2, 1.9);
  keyLight.position.set(9, 15, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 45;
  keyLight.shadow.camera.left = -14;
  keyLight.shadow.camera.right = 14;
  keyLight.shadow.camera.top = 14;
  keyLight.shadow.camera.bottom = -14;
  keyLight.shadow.bias = -0.0006;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x5c86ad, 0.9);
  rimLight.position.set(-11, 6, -9);
  scene.add(rimLight);
}

/* ==================================================================
   3. 场景搭建
   ================================================================== */
function createPlatform() {
  platformGroup = new THREE.Group();
  scene.add(platformGroup);

  // 石台主体：上宽下窄的石柱，露出一截侧面，才有"悬在空中"的体积感
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(CONFIG.platformRadius, CONFIG.platformRadius * 0.62, 1.7, 72, 1),
    new THREE.MeshStandardMaterial({ color: CONFIG.color.stone, roughness: 0.94, metalness: 0.06 })
  );
  body.position.y = -0.85;
  body.castShadow = true;
  body.receiveShadow = true;
  platformGroup.add(body);

  // 石台下方的倒锥，像从地里拔出来的一块残根
  const root = new THREE.Mesh(
    new THREE.ConeGeometry(CONFIG.platformRadius * 0.62, 3.4, 48, 1),
    new THREE.MeshStandardMaterial({ color: 0x1c222a, roughness: 1, metalness: 0 })
  );
  root.rotation.x = Math.PI;
  root.position.y = -3.4;
  platformGroup.add(root);

  // 台面：单独一层，方便接收光点与影子的落影
  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(CONFIG.platformRadius * 0.999, 72),
    new THREE.MeshStandardMaterial({ color: CONFIG.color.stoneInner, roughness: 0.86, metalness: 0.1 })
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.002;
  surface.receiveShadow = true;
  platformGroup.add(surface);

  // 台面上的同心刻度环（for 循环生成，明暗交替）
  for (let i = 1; i <= 4; i++) {
    const radius = i * 1.9;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + 0.045, 96),
      new THREE.MeshBasicMaterial({
        color: CONFIG.color.gold,
        transparent: true,
        opacity: 0.3 - i * 0.045,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    platformGroup.add(ring);
  }

  // 台面上的放射状石缝：12 条薄长条，从中心向外，强化秩序感
  const seamMaterial = new THREE.MeshBasicMaterial({ color: 0x1a2129, transparent: true, opacity: 0.6 });
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.12;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.004, 0.06), seamMaterial);
    seam.position.set(Math.cos(angle) * 5.4, 0.008, Math.sin(angle) * 5.4);
    seam.rotation.y = -angle;
    platformGroup.add(seam);
  }

  // 中心圆盘
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(1.55, 56),
    new THREE.MeshStandardMaterial({
      color: 0x404a58,
      roughness: 0.7,
      metalness: 0.25,
      emissive: 0x1a1208,
      emissiveIntensity: 0.6,
    })
  );
  core.rotation.x = -Math.PI / 2;
  core.position.y = 0.014;
  core.receiveShadow = true;
  platformGroup.add(core);

  // 边缘一圈矮灯柱，既是视觉边界，也是"走出去就掉下去"的提示
  const pillarGeo = new THREE.BoxGeometry(0.16, 0.52, 0.16);
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2;
    const pillar = new THREE.Mesh(
      pillarGeo,
      new THREE.MeshStandardMaterial({
        color: 0x8a6a35,
        emissive: CONFIG.color.gold,
        emissiveIntensity: 0.55,
        roughness: 0.5,
        metalness: 0.4,
      })
    );
    pillar.position.set(
      Math.cos(angle) * (CONFIG.platformRadius - 0.35),
      0.26,
      Math.sin(angle) * (CONFIG.platformRadius - 0.35)
    );
    pillar.castShadow = true;
    platformGroup.add(pillar);
  }

  createRocks();
  createAtmosphere();
}

/* ---------- 氛围：石台下的雾光 + 缓慢上升的尘埃 ---------- */
let dust = null;
let dustSpeeds = null;

function makeMistTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(146, 180, 210, 0.55)');
  grad.addColorStop(0.42, 'rgba(108, 142, 172, 0.18)');
  grad.addColorStop(1, 'rgba(70, 100, 130, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createAtmosphere() {
  // 石台正下方的一层柔光，从上方看会在边缘透出来
  const mist = new THREE.Mesh(
    new THREE.CircleGeometry(CONFIG.platformRadius * 4.2, 64),
    new THREE.MeshBasicMaterial({
      map: makeMistTexture(),
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  mist.rotation.x = -Math.PI / 2;
  mist.position.y = -5.2;
  scene.add(mist);

  // 尘埃：在台面上方缓慢上升，到顶再回到底部，循环使用同一批点
  const count = 240;
  const positions = new Float32Array(count * 3);
  dustSpeeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * CONFIG.platformRadius * 1.3;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.random() * 7;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
    dustSpeeds[i] = 0.12 + Math.random() * 0.35;
  }

  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xffd9a0,
      size: 0.07,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  scene.add(dust);
}

/* ---------- 岩石：低多边形障碍 ---------- */
function createRocks() {
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: CONFIG.color.rock,
    roughness: 0.95,
    metalness: 0.05,
    flatShading: true,
  });

  CONFIG.rocks.forEach((spec, index) => {
    const geo = new THREE.IcosahedronGeometry(spec.r, 0); // detail=0：低面数，保留棱角
    const rock = new THREE.Mesh(geo, rockMaterial);
    rock.position.set(spec.x, spec.h * 0.42, spec.z);
    rock.scale.set(1, spec.h / (spec.r * 1.6), 1);
    rock.rotation.set(index * 0.7, index * 1.3, index * 0.4);
    rock.castShadow = true;
    rock.receiveShadow = true;
    rock.userData.collideRadius = spec.r * 0.92;
    platformGroup.add(rock);
  });
}

/* ---------- 玩家：一颗提着的灯 ---------- */
function createPlayer() {
  const group = new THREE.Group();

  const orbBody = new THREE.Mesh(
    new THREE.SphereGeometry(player.radius, 32, 24),
    new THREE.MeshStandardMaterial({
      color: 0xffe9c4,
      emissive: CONFIG.color.ember,
      emissiveIntensity: 1.5,
      roughness: 0.35,
      metalness: 0.15,
    })
  );
  orbBody.castShadow = true;
  group.add(orbBody);

  // 外圈光环：Torus 旋转到水平，跟着玩家微微起伏
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.014, 8, 48),
    new THREE.MeshBasicMaterial({ color: CONFIG.color.gold, transparent: true, opacity: 0.55 })
  );
  halo.rotation.x = Math.PI / 2;
  group.add(halo);

  // 一盏跟随玩家的点光：照亮脚下的石面
  const light = new THREE.PointLight(CONFIG.color.gold, 2.6, 14, 2);
  light.position.y = 0.3;
  group.add(light);

  group.position.set(0, player.radius + 0.02, 0);
  scene.add(group);

  player.group = group;
  player.light = light;
  player.halo = halo;
}

/* ---------- 光点：八面体 + 光晕贴片 + 光柱 ---------- */
function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 226, 168, 1)');
  grad.addColorStop(0.28, 'rgba(255, 199, 110, 0.55)');
  grad.addColorStop(1, 'rgba(255, 180, 80, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let glowTexture = null;

function createOrbVisual() {
  const group = new THREE.Group();

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.27, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfff2d2,
      emissive: CONFIG.color.gold,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.3,
      flatShading: true,
    })
  );
  crystal.castShadow = true;
  group.add(crystal);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.scale.setScalar(1.9);
  group.add(halo);

  // 细光柱：让光点在远处也能被看见（上细下粗，像一小束光）
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.075, 2.2, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: CONFIG.color.gold,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  beam.position.y = 0.95;
  group.add(beam);

  return group;
}

function spawnOrbs() {
  if (!glowTexture) glowTexture = makeGlowTexture();

  CONFIG.orbSpawns.slice(0, CONFIG.orbCount).forEach((spawn, index) => {
    const group = createOrbVisual();
    const x = Math.cos(spawn.angle) * spawn.dist;
    const z = Math.sin(spawn.angle) * spawn.dist;
    group.position.set(x, CONFIG.orbHeight, z);
    group.userData = {
      baseY: CONFIG.orbHeight,
      phase: index * 0.8,
      collected: false,
    };
    scene.add(group);
    orbs.push(group);
  });
}

/* ---------- 背景：星空 + 远处漂浮的石岛 ---------- */
function createBackground() {
  // 星空：随机撒在一个球壳上
  const starCount = 900;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const radius = 45 + Math.random() * 70;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 1.6 - 0.6);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi) * 0.7 + 6;
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: 0xb9cade,
      size: 0.45,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    })
  );
  scene.add(stars);

  // 远处的浮岛：只用几个圆柱 + 低多边形石块，慢速上下浮动
  const islandSpecs = [
    { x: -38, y: -6.5, z: -30, r: 5.0, h: 1.6 },
    { x: 36, y: 3.0, z: -42, r: 4.2, h: 1.3 },
    { x: -32, y: 8.5, z: 36, r: 3.4, h: 1.1 },
    { x: 46, y: -7.5, z: 20, r: 5.6, h: 1.8 },
    { x: 10, y: -9.0, z: -56, r: 4.0, h: 1.2 },
  ];

  islandSpecs.forEach((spec, index) => {
    const island = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.r, spec.r * 0.5, spec.h, 7, 1),
      new THREE.MeshStandardMaterial({
        color: 0x263039,
        roughness: 1,
        flatShading: true,
      })
    );
    island.add(base);

    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(spec.r * 0.8, spec.h * 1.6, 6, 1),
      new THREE.MeshStandardMaterial({ color: 0x1e262e, roughness: 1, flatShading: true })
    );
    cap.position.y = -spec.h * 1.05;
    cap.rotation.x = Math.PI;
    island.add(cap);

    island.position.set(spec.x, spec.y, spec.z);
    island.userData.baseY = spec.y;
    island.userData.phase = index * 1.7;
    scene.add(island);
    islands.push(island);
  });
}

const islands = [];

/* ==================================================================
   4. 游戏逻辑
   ================================================================== */
function bindInput() {
  window.addEventListener('keydown', (event) => {
    const code = event.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      event.preventDefault();
    }

    if (code === 'Space' && state.phase === 'ready') {
      startRound();
      return;
    }
    if (code === 'KeyR') {
      restartRound();
      return;
    }
    keys.add(code);
  });

  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
}

function startRound() {
  if (state.phase !== 'ready') return;
  state.phase = 'playing';
  state.timeLeft = CONFIG.roundTime;
  state.elapsed = 0;
  playTone(523.25, 0.12, 0.05);
  setTimeout(() => playTone(783.99, 0.18, 0.05), 110);
  showOverlay(null);
  document.getElementById('hud').classList.add('is-visible');
}

function restartRound() {
  // 清掉旧的光点
  [...orbs, ...fadingOrbs].forEach((orb) => scene.remove(orb));
  orbs.length = 0;
  fadingOrbs.length = 0;
  spawnOrbs();

  // 玩家回到中心，速度归零
  player.group.position.set(0, player.radius + 0.02, 0);
  player.velocity.set(0, 0, 0);
  followTarget.set(0, 0.4, 0);

  state.phase = 'playing';
  state.score = 0;
  state.timeLeft = CONFIG.roundTime;
  state.elapsed = 0;
  state.fallTimer = 0;

  showOverlay(null);
  document.getElementById('hud').classList.add('is-visible');
  updateHUD();
}

/* ---------- 每帧：玩家移动 ---------- */
const forwardVector = new THREE.Vector3();
const rightVector = new THREE.Vector3();
const desiredVelocity = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);

function updatePlayer(dt) {
  // WASD / 方向键 → 归一化的输入向量
  let inputX = 0;
  let inputZ = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) inputZ += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) inputZ -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) inputX -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) inputX += 1;

  // 方向相对相机：按 W 就是"往画面里走"，转视角后依然直觉
  camera.getWorldDirection(forwardVector);
  forwardVector.y = 0;
  forwardVector.normalize();
  rightVector.crossVectors(forwardVector, worldUp).normalize();

  desiredVelocity.set(0, 0, 0);
  if (inputX !== 0 || inputZ !== 0) {
    desiredVelocity
      .addScaledVector(forwardVector, inputZ)
      .addScaledVector(rightVector, inputX)
      .normalize()
      .multiplyScalar(CONFIG.maxSpeed);
  }

  // 用指数插值做加速与减速，避免一顿一顿的移动
  const blend = 1 - Math.exp(-CONFIG.accel * dt);
  player.velocity.lerp(desiredVelocity, blend);
  player.group.position.addScaledVector(player.velocity, dt);

  resolveRockCollision();

  // 走出石台 → 坠落
  const distanceFromCenter = Math.hypot(player.group.position.x, player.group.position.z);
  if (distanceFromCenter > CONFIG.platformRadius - 0.1) {
    state.phase = 'falling';
    state.fallTimer = 0;
    playTone(160, 0.5, 0.07, 'sawtooth');
  }

  // 视觉细节：灯光随速度轻微呼吸，光环跟着倾斜
  const speedRatio = Math.min(player.velocity.length() / CONFIG.maxSpeed, 1);
  player.halo.scale.setScalar(1 + Math.sin(state.elapsed * 4) * 0.04 + speedRatio * 0.12);
  player.halo.material.opacity = 0.4 + speedRatio * 0.4;
  player.group.rotation.y += dt * 0.7;
}

/* ---------- 岩石碰撞：圆形推出 ---------- */
function resolveRockCollision() {
  CONFIG.rocks.forEach((spec) => {
    const dx = player.group.position.x - spec.x;
    const dz = player.group.position.z - spec.z;
    const distance = Math.hypot(dx, dz);
    const minDistance = spec.r * 0.92 + player.radius;
    if (distance < minDistance && distance > 0.0001) {
      const push = (minDistance - distance) / distance;
      player.group.position.x += dx * push;
      player.group.position.z += dz * push;
      // 撞墙时把朝向岩石的速度削掉，手感更实
      player.velocity.multiplyScalar(0.82);
    }
  });
}

/* ---------- 每帧：光点悬浮与拾取 ---------- */
function updateOrbs(dt) {
  orbs.forEach((orb) => {
    orb.position.y = orb.userData.baseY + Math.sin(state.elapsed * 1.8 + orb.userData.phase) * 0.13;
    orb.rotation.y += dt * 0.9;
    orb.children[1].material.opacity = 0.75 + Math.sin(state.elapsed * 3 + orb.userData.phase) * 0.2;
  });

  if (state.phase !== 'playing') return;

  for (let i = orbs.length - 1; i >= 0; i--) {
    const orb = orbs[i];
    const distance = orb.position.distanceTo(player.group.position);
    if (distance < 1.0) {
      collectOrb(orb, i);
    }
  }
}

function collectOrb(orb, index) {
  orbs.splice(index, 1);
  state.score += 1;
  orb.userData.life = 1;
  fadingOrbs.push(orb);

  playTone(660 + state.score * 45, 0.16, 0.06);
  flashScreen();
  updateHUD();

  if (state.score >= CONFIG.orbCount) {
    winRound();
  }
}

/* ---------- 拾取动画：放大 + 淡出 ---------- */
function updateFadingOrbs(dt) {
  for (let i = fadingOrbs.length - 1; i >= 0; i--) {
    const orb = fadingOrbs[i];
    orb.userData.life -= dt * 2.4;
    const life = Math.max(orb.userData.life, 0);
    orb.scale.setScalar(1 + (1 - life) * 2.2);
    orb.position.y += dt * 1.6;
    orb.children.forEach((child) => {
      if (child.material) {
        child.material.opacity = life;
        child.material.transparent = true;
      }
    });
    if (life <= 0) {
      scene.remove(orb);
      fadingOrbs.splice(i, 1);
    }
  }
}

/* ---------- 计时 ---------- */
function updateTimer(dt) {
  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    loseRound('timeout');
  }
}

/* ---------- 坠落动画 ---------- */
function updateFalling(dt) {
  state.fallTimer += dt;
  player.group.position.y -= dt * (3 + state.fallTimer * 9);
  player.light.intensity = Math.max(3.2 * (1 - state.fallTimer), 0);
  if (state.fallTimer > 0.85) {
    loseRound('fall');
  }
}

/* ---------- 胜负 ---------- */
function winRound() {
  if (state.phase !== 'playing') return;
  state.phase = 'won';
  document.getElementById('win-time').textContent = state.elapsed.toFixed(1);
  document.getElementById('win-score').textContent = String(state.score * 100 + Math.round(state.timeLeft * 10));
  showOverlay('win');
  playTone(523.25, 0.16, 0.06);
  setTimeout(() => playTone(659.25, 0.16, 0.06), 130);
  setTimeout(() => playTone(783.99, 0.24, 0.06), 260);
  setTimeout(() => playTone(1046.5, 0.4, 0.05), 400);
}

function loseRound(reason) {
  // 允许从 playing 或 falling 进入失败态；已经结束时不再重复触发
  if (state.phase === 'won' || state.phase === 'lost') return;
  state.phase = 'lost';
  document.getElementById('lose-score').textContent = String(state.score);
  if (reason === 'timeout') {
    document.getElementById('lose-kicker').textContent = '时间到';
    document.getElementById('lose-title').textContent = '光散了';
    document.getElementById('lose-sub').textContent = '再快一点，别在岩石上磨蹭。';
    playTone(220, 0.5, 0.07, 'triangle');
  } else {
    document.getElementById('lose-kicker').textContent = '坠落';
    document.getElementById('lose-title').textContent = '你走出了石台';
    document.getElementById('lose-sub').textContent = '边缘那圈灯柱不是装饰，它标的是安全的边界。';
    playTone(120, 0.7, 0.08, 'sawtooth');
  }
  showOverlay('lose');
}

/* ---------- 相机跟随 ---------- */
function updateCamera(dt) {
  if (!player.group) return;

  // 目标点平滑追玩家，同时把相机跟着平移，保持"绕玩家转"的手感
  const targetPoint = player.group.position.clone();
  targetPoint.y = 0.45;
  followTarget.lerp(targetPoint, 1 - Math.exp(-CONFIG.camera.follow * dt));

  const delta = followTarget.clone().sub(controls.target);
  controls.target.copy(followTarget);
  camera.position.add(delta);

  controls.update();
}

/* ==================================================================
   5. 界面与音效
   ================================================================== */
const overlayIds = { start: 'overlay-start', win: 'overlay-win', lose: 'overlay-lose' };

function showOverlay(kind) {
  Object.entries(overlayIds).forEach(([key, id]) => {
    document.getElementById(id).classList.toggle('is-hidden', key !== kind);
  });
  const hud = document.getElementById('hud');
  hud.classList.toggle('is-visible', kind === null);
}

function updateHUD() {
  document.getElementById('score').textContent = String(state.score);
  const fill = document.getElementById('timer-fill');
  const ratio = Math.max(state.timeLeft / CONFIG.roundTime, 0);
  fill.style.transform = `scaleX(${ratio})`;
  fill.classList.toggle('is-low', state.timeLeft <= 15);
  document.getElementById('state-label').textContent = state.timeLeft <= 15 ? '快没时间' : '拾光中';
}

function flashScreen() {
  const flash = document.getElementById('flash');
  flash.style.transition = 'opacity .06s ease-out';
  flash.style.opacity = '0.35';
  setTimeout(() => {
    flash.style.transition = 'opacity .32s ease-out';
    flash.style.opacity = '0';
  }, 70);
}

function bindUI() {
  document.getElementById('btn-start').addEventListener('click', startRound);
  document.getElementById('btn-again-win').addEventListener('click', restartRound);
  document.getElementById('btn-again-lose').addEventListener('click', restartRound);
}

/* ---------- 音效：WebAudio 直接合成，不需要音频文件 ---------- */
let audioContext = null;

function playTone(frequency, duration, volume = 0.06, type = 'sine') {
  try {
    if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {
    // 静音环境或浏览器限制时静默失败，不影响游戏
  }
}

/* ---------- 主循环 ---------- */
let fpsFrames = 0;
let fpsTime = 0;

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  state.elapsed += dt;

  updateOrbs(dt);
  updateFadingOrbs(dt);

  if (state.phase === 'playing') {
    updatePlayer(dt);
    updateTimer(dt);
    updateHUD();
  } else if (state.phase === 'falling') {
    updateFalling(dt);
  }

  // 远景浮岛缓慢上下浮动
  islands.forEach((island) => {
    island.position.y = island.userData.baseY + Math.sin(state.elapsed * 0.4 + island.userData.phase) * 0.6;
    island.rotation.y += 0.0006;
  });
  if (platformGroup) platformGroup.rotation.y = Math.sin(state.elapsed * 0.1) * 0.004;

  // 尘埃缓慢上升，到顶回到底部
  if (dust && dustSpeeds) {
    const dustPositions = dust.geometry.attributes.position.array;
    for (let i = 0; i < dustSpeeds.length; i++) {
      dustPositions[i * 3 + 1] += dustSpeeds[i] * dt;
      if (dustPositions[i * 3 + 1] > 7) dustPositions[i * 3 + 1] = 0.1;
    }
    dust.geometry.attributes.position.needsUpdate = true;
  }

  updateCamera(dt);
  renderer.render(scene, camera);

  // 帧率显示（0.5 秒刷新一次）
  fpsFrames += 1;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    document.getElementById('fps').textContent = Math.round(fpsFrames / fpsTime) + ' FPS';
    fpsFrames = 0;
    fpsTime = 0;
  }
}

/* ---------- 窗口尺寸变化 ---------- */
function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}

init();
