const CANVAS_WIDTH = 1120;
const CANVAS_HEIGHT = 720;
const GRID_W = 70;
const GRID_H = 45;
const CELL_W = CANVAS_WIDTH / GRID_W;
const CELL_H = CANVAS_HEIGHT / GRID_H;
const METER_SCALE = CANVAS_WIDTH / 14;
const METER_HEIGHT = CANVAS_HEIGHT / 9;

// Wall Materials (dB loss per pass)
const MATERIALS = {
  drywall: 3,
  brick: 8,
  concrete: 15
};

// Router Physics
const TX_POWER = -28;
const PATH_LOSS_EXPONENT = 20;
const FREQ_2_4 = 2.4;
const FREQ_5 = 5.0;
const RIPPLE_SCALE_2_4 = 1.9;
const RIPPLE_SCALE_5 = 1.1;
const WAVELENGTH_2_4 = 1.9;
const WAVELENGTH_5 = 1.1;
const FREQ_LOSS_5G = 6;
const WALL_LOSS_5G = 1.4;
const MIN_DIST = 0.4;

// --- DOM ELEMENTS ---
const els = {
  mapWrap: document.getElementById('map-wrap'),
  plan: document.getElementById('plan'),
  coverage: document.getElementById('coverage'),
  usable: document.getElementById('usable'),
  dead: document.getElementById('dead'),
  quality: document.getElementById('quality'),
  live: document.getElementById('live'),
  guessResult: document.getElementById('guess-result'),
  dragResult: document.getElementById('drag-result'),
  wallsResult: document.getElementById('walls-result'),
  channelResult: document.getElementById('channel-result'),
  challengeResult: document.getElementById('challenge-result'),
  score: document.getElementById('score'),
  quizResult: document.getElementById('quiz-result'),
  routerX: document.getElementById('router-x'),
  routerY: document.getElementById('router-y'),
  channel: document.getElementById('channel'),
  channelOut: document.getElementById('channel-out'),
  neighborOn: document.getElementById('neighbor-on'),
  barSpeed: document.getElementById('bar-speed'),
  barReach: document.getElementById('bar-reach'),
  btns: {
    guess: document.querySelectorAll('.guess-btn'),
    material: document.querySelectorAll('.material-btn'),
    freq: document.querySelectorAll('.freq-btn'),
    scenario: document.querySelectorAll('.scenario-btn'),
    quiz: document.querySelectorAll('.quiz-btn')
  }
};

// --- STATE ---
let state = {
  router: { x: 1.2, y: 1.2 },
  material: 'brick',
  freq: FREQ_2_4,
  channel: 6,
  neighborOn: false,
  scenario: 0,
  solvedScenarios: new Set(),
  isDragging: false,
  animFrame: null,
  animTime: 0
};

// --- MAP DATA ---
const walls = [
  { x1: 0, y1: 0, x2: 14, y2: 0, inner: false },
  { x1: 14, y1: 0, x2: 14, y2: 9, inner: false },
  { x1: 14, y1: 9, x2: 0, y2: 9, inner: false },
  { x1: 0, y1: 9, x2: 0, y2: 0, inner: false },
  { x1: 4, y1: 0, x2: 4, y2: 4, inner: true },
  { x1: 4, y1: 5, x2: 4, y2: 9, inner: true },
  { x1: 8, y1: 0, x2: 8, y2: 9, inner: true },
  { x1: 0, y1: 4, x2: 4, y2: 4, inner: true },
  { x1: 4, y1: 4, x2: 8, y2: 4, inner: true },
  { x1: 8, y1: 4, x2: 14, y2: 4, inner: true }
];

const fridge = { x: 10, y: 0, w: 2, h: 2 };

// --- MATH HELPERS ---
const m2px = (m) => m * METER_SCALE;
const m2pxY = (m) => m * METER_HEIGHT;
const distSq = (x1, y1, x2, y2) => (x1 - x2) ** 2 + (y1 - y2) ** 2;

const distToSegment = (px, py, x1, y1, x2, y2) => {
  const l2 = (x1 - x2) ** 2 + (y1 - y2) ** 2;
  if (l2 === 0) return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * (x2 - x1);
  const cy = y1 + t * (y2 - y1);
  return { dist: Math.sqrt((px - cx) ** 2 + (py - cy) ** 2), cx, cy };
};

const insideRect = (px, py, rx, ry, rw, rh) => px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;

// --- CORE LOGIC ---

function calculateSignal(x, y) {
  const dist = Math.sqrt((x - state.router.x) ** 2 + (y - state.router.y) ** 2);
  if (dist < MIN_DIST) return -30;

  let path = PATH_LOSS_EXPONENT * Math.log10(dist);
  if (state.freq === FREQ_5) path += FREQ_LOSS_5G;

  let wallLoss = 0;
  for (const w of walls) {
    // Only count walls with inner===true for signal path calculations
    if (!w.inner) continue;

    const r1x = state.router.x; const r1y = state.router.y;
    const r2x = x; const r2y = y;
    const w1x = w.x1; const w1y = w.y1;
    const w2x = w.x2; const w2y = w.y2;

    const denom = (r1x - r2x) * (w1y - w2y) - (r1y - r2y) * (w1x - w2x);
    if (denom === 0) continue;

    const ua = ((r1x - w1x) * (w1y - w2y) - (r1y - w1y) * (w1x - w2x)) / denom;
    const ub = ((r1x - w1x) * (r1y - r2y) - (r1y - w1y) * (r1x - r2x)) / denom;

    if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) {
      wallLoss += MATERIALS[state.material] * (state.freq === FREQ_5 ? WALL_LOSS_5G : 1);
    }
  }

  // Fridge: segment-rectangle intersection against 4 edges
  const r1x = state.router.x; const r1y = state.router.y;
  const r2x = x; const r2y = y;
  const frx = fridge.x; const fry = fridge.y;
  const frw = fridge.w; const frh = fridge.h;
  const edges = [
    { x1: frx, y1: fry, x2: frx + frw, y2: fry },
    { x1: frx + frw, y1: fry, x2: frx + frw, y2: fry + frh },
    { x1: frx + frw, y1: fry + frh, x2: frx, y2: fry + frh },
    { x1: frx, y1: fry + frh, x2: frx, y2: fry }
  ];
  let fridgeHit = false;
  for (const e of edges) {
    const denom = (r1x - r2x) * (e.y1 - e.y2) - (r1y - r2y) * (e.x1 - e.x2);
    if (denom === 0) continue;
    const ua = ((r1x - e.x1) * (e.y1 - e.y2) - (r1y - e.y1) * (e.x1 - e.x2)) / denom;
    const ub = ((r1x - e.x1) * (r1y - r2y) - (r1y - e.y1) * (r1x - r2x)) / denom;
    if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) {
      fridgeHit = true;
      break;
    }
  }
  if (fridgeHit) wallLoss += 18;

  const wavelength = state.freq === FREQ_5 ? WAVELENGTH_5 : WAVELENGTH_2_4;
  const ripple = 6 * (0.5 + 0.5 * Math.cos(2 * Math.PI * dist / wavelength));

  let signal = TX_POWER - path - wallLoss - ripple;

  // Neighbor Penalty
  if (state.neighborOn) {
    const nDist = Math.sqrt((x - 15.5) ** 2 + (y - 4.5) ** 2);
    const channelDiff = Math.abs(state.channel - 6);
    const overlap = Math.max(0, 1 - channelDiff / 5);
    const penalty = overlap * Math.max(0, 22 - 4 * nDist);
    signal -= penalty;
  }

  return Math.round(signal);
}

let cache = { heatmap: null, plate: null, sig: '', dirty: true };

function updateStats() {
  if (!cache.dirty) return;

  let cov = 0, usable = 0, dead = 0;
  const total = GRID_W * GRID_H;

  for (let gx = 0; gx < GRID_W; gx++) {
    for (let gy = 0; gy < GRID_H; gy++) {
      const x = (gx / GRID_W) * 14;
      const y = (gy / GRID_H) * 9;
      const sig = calculateSignal(x, y);
      
      if (sig >= -67) cov++;
      if (sig >= -75) usable++;
      if (sig < -75) dead++;
    }
  }

  const covPct = Math.round((cov / total) * 100);
  const usablePct = Math.round((usable / total) * 100);
  const deadPct = Math.round((dead / total) * 100);
  
  let quality = covPct - (deadPct * 0.5);
  quality = Math.max(0, Math.min(100, quality));

  els.coverage.textContent = covPct + '%';
  els.usable.textContent = usablePct + '%';
  els.dead.textContent = deadPct + '%';
  els.quality.textContent = Math.round(quality);

  els.barSpeed.style.width = state.freq === FREQ_5 ? '95%' : '45%';
  els.barReach.style.width = state.freq === FREQ_5 ? '55%' : '90%';

  checkScenarios(quality, covPct, deadPct, 0, 0);

  cache.dirty = false;
  // Only update aria-live when stats actually change
  els.live.textContent = `Coverage: ${covPct}%, Quality: ${Math.round(quality)}`;
}

function checkScenarios(quality, cov, dead, overlap, nDist) {
  if (state.solvedScenarios.has(state.scenario)) return;

  let msg = "";
  let targetMet = false;

  if (state.scenario === 1) {
    if (state.material === 'drywall' && !state.neighborOn && cov >= 85) {
      targetMet = true;
      msg = "Scenario 1 Complete! Drywall helps signal.";
    } else if (state.material !== 'drywall') {
      msg = "Scenario 1: Use 'Drywall' material.";
    } else if (state.neighborOn) {
      msg = "Scenario 1: Turn off the neighbor router.";
    } else {
      msg = "Scenario 1: Move router to get >= 85% coverage.";
    }
  }
  else if (state.scenario === 2) {
    if (state.material === 'concrete' && cov >= 65) {
      targetMet = true;
      msg = "Scenario 2 Complete! Concrete is tough.";
    } else if (state.material !== 'concrete') {
      msg = "Scenario 2: Use 'Concrete' material.";
    } else {
      msg = "Scenario 2: Move router to get >= 65% coverage.";
    }
  }
  else if (state.scenario === 3) {
    // Scenario 3 inverted: neighborOn AND overlap===0 (channel 1 or 11) AND quality>=65
    if (state.neighborOn && overlap === 0 && quality >= 65) {
      targetMet = true;
      msg = "Scenario 3 Complete! Avoid channel overlap.";
    } else if (!state.neighborOn) {
      msg = "Scenario 3: Turn on the neighbor router.";
    } else if (overlap > 0) {
      msg = "Scenario 3: Change channel to 6 to see interference.";
    } else {
      msg = "Scenario 3: Move router or change channel to improve quality.";
    }
  }

  if (targetMet) {
    state.solvedScenarios.add(state.scenario);
    els.score.textContent = `Scenarios solved: ${state.solvedScenarios.size}/3`;
    els.challengeResult.textContent = msg;
    els.challengeResult.className = "success result";
  } else if (state.scenario > 0) {
    els.challengeResult.textContent = msg;
    els.challengeResult.className = "warning result";
  }
}

// === PATCH A: replace getHeatmapColor and draw() ===
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const getHeatmapColor = (db) => {
  if (db >= -50) return { r: 255, g: 195, b: 64, a: 0.95 };
  if (db >= -67) return { r: 46, g: 210, b: 166, a: 0.95 };
  if (db >= -75) return { r: 110, g: 155, b: 205, a: 0.95 };
  return { r: 109, g: 84, b: 168, a: 0.92 };
};

const draw = () => {
  const { animTime, isDragging, router, neighborOn, solvedScenarios } = state;
  const { x, y } = router;
  const px = m2px(x);
  const py = m2pxY(y);
  const ctx = els.plan.getContext('2d');
  const { width, height } = els.plan;

  // 1. Clear & Background
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#16202e';
  ctx.fillRect(0, 0, width, height);

  // 2. Signature Check & Cache
  const sig = `${x.toFixed(2)}-${y.toFixed(2)}-${state.material}-${state.freq}-${state.channel}-${neighborOn}-${els.mapWrap.classList.contains('locked')}`;
  if (cache.plate && cache.sig === sig) {
    ctx.drawImage(cache.plate, 0, 0);
  } else {
    // Recompute Plate
    const plate = document.createElement('canvas');
    plate.width = width;
    plate.height = height;
    const pCtx = plate.getContext('2d');
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';

    // 2a. Heatmap
    if (!cache.heatmap) cache.heatmap = document.createElement('canvas');
    cache.heatmap.width = GRID_W;
    cache.heatmap.height = GRID_H;
    const hCtx = cache.heatmap.getContext('2d');
    const imgData = hCtx.createImageData(GRID_W, GRID_H);
    let minDb = -100;
    let deadCount = 0;
    let weakestX = 0;
    let weakestY = 0;
    let weakestDb = 999;

    for (let i = 0; i < GRID_W * GRID_H; i++) {
      const gx = i % GRID_W;
      const gy = Math.floor(i / GRID_W);
      const db = calculateSignal((gx + 0.5) / GRID_W * 14, (gy + 0.5) / GRID_H * 9);
      if (db < minDb) minDb = db;
      if (db < -75) deadCount++;
      if (db < weakestDb) {
        weakestDb = db;
        weakestX = gx;
        weakestY = gy;
      }
      const c = getHeatmapColor(db);
      imgData.data[i * 4] = c.r;
      imgData.data[i * 4 + 1] = c.g;
      imgData.data[i * 4 + 2] = c.b;
      imgData.data[i * 4 + 3] = c.a * 255;
    }
    hCtx.putImageData(imgData, 0, 0);
    pCtx.drawImage(cache.heatmap, 0, 0, GRID_W, GRID_H, 0, 0, width, height);

    // 2b. Floor Plan Linework
    pCtx.lineCap = 'round';
    pCtx.lineJoin = 'round';
    pCtx.strokeStyle = '#f4ecdc';
    const wallThick = { drywall: 5, brick: 8, concrete: 12 }[state.material];
    pCtx.lineWidth = 10;
    pCtx.shadowColor = 'rgba(0,0,0,0.3)';
    pCtx.shadowBlur = 4;
    pCtx.shadowOffsetY = 2;

    // Outer Walls
    pCtx.beginPath();
    pCtx.rect(0, 0, width, height);
    pCtx.stroke();

    // Inner Walls
    pCtx.lineWidth = wallThick;
    pCtx.shadowBlur = 0;
    pCtx.beginPath();
    // x=4 vertical
    pCtx.moveTo(m2px(4), 0); pCtx.lineTo(m2px(4), m2pxY(4));
    pCtx.moveTo(m2px(4), m2pxY(5)); pCtx.lineTo(m2px(4), height);
    // x=8 vertical
    pCtx.moveTo(m2px(8), 0); pCtx.lineTo(m2px(8), height);
    // y=4 horizontal
    pCtx.moveTo(0, m2pxY(4)); pCtx.lineTo(m2px(4), m2pxY(4));
    pCtx.moveTo(m2px(4), m2pxY(4)); pCtx.lineTo(m2px(8), m2pxY(4));
    pCtx.moveTo(m2px(8), m2pxY(4)); pCtx.lineTo(width, m2pxY(4));
    pCtx.stroke();

    // Door Swing (Gap at x=4, y=4-5)
    pCtx.beginPath();
    pCtx.arc(m2px(4), m2pxY(5), m2px(1), -Math.PI / 2, 0, false);
    pCtx.strokeStyle = 'rgba(244, 236, 220, 0.5)';
    pCtx.lineWidth = 2;
    pCtx.stroke();
    // Door leaf
    pCtx.beginPath();
    pCtx.moveTo(m2px(4), m2pxY(4));
    pCtx.lineTo(m2px(4), m2pxY(5));
    pCtx.stroke();

    // 2c. Furniture Silhouettes
    pCtx.lineWidth = 2;
    pCtx.strokeStyle = 'rgba(244, 236, 220, 0.7)';
    pCtx.fillStyle = 'rgba(244, 236, 220, 0.07)';
    
    // Living Room (0-4, 0-4)
    // Rug
    pCtx.fillRect(m2px(0.5), m2pxY(0.5), m2px(3), m2pxY(3));
    pCtx.strokeRect(m2px(0.5), m2pxY(0.5), m2px(3), m2pxY(3));
    // Sofa
    pCtx.fillRect(m2px(0.5), m2pxY(3.5), m2px(2.5), m2pxY(0.5));
    pCtx.strokeRect(m2px(0.5), m2pxY(3.5), m2px(2.5), m2pxY(0.5));
    // TV
    pCtx.fillRect(m2px(2.5), m2pxY(0.5), m2px(1), m2pxY(1));
    pCtx.strokeRect(m2px(2.5), m2pxY(0.5), m2px(1), m2pxY(1));

    // Dining (4-8, 0-4)
    // Table
    pCtx.beginPath();
    pCtx.rect(m2px(5.5), m2pxY(1.5), m2px(2), m2pxY(1));
    pCtx.stroke();
    // Chairs
    pCtx.beginPath();
    pCtx.arc(m2px(5.5), m2pxY(1.5), m2px(0.5), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();
    pCtx.beginPath();
    pCtx.arc(m2px(7.5), m2pxY(1.5), m2px(0.5), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();
    pCtx.beginPath();
    pCtx.arc(m2px(6.5), m2pxY(0.5), m2px(0.5), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();
    pCtx.beginPath();
    pCtx.arc(m2px(6.5), m2pxY(2.5), m2px(0.5), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();

    // Kitchen (8-14, 0-4)
    // Counter
    pCtx.beginPath();
    pCtx.moveTo(m2px(8), m2pxY(0));
    pCtx.lineTo(m2px(14), m2pxY(0));
    pCtx.lineTo(m2px(14), m2pxY(2));
    pCtx.lineTo(m2px(8), m2pxY(2));
    pCtx.stroke();
    // Fridge
    pCtx.fillStyle = 'rgba(244, 236, 220, 0.2)';
    pCtx.fillRect(m2px(fridge.x), m2pxY(fridge.y), m2px(fridge.w), m2pxY(fridge.h));
    pCtx.strokeRect(m2px(fridge.x), m2pxY(fridge.y), m2px(fridge.w), m2pxY(fridge.h));

    // Bedroom (8-14, 4-9)
    // Bed
    pCtx.fillRect(m2px(9.5), m2pxY(5.5), m2px(3), m2pxY(2));
    pCtx.strokeRect(m2px(9.5), m2pxY(5.5), m2px(3), m2pxY(2));
    // Pillows
    pCtx.fillRect(m2px(9.5), m2pxY(5.5), m2px(0.8), m2pxY(0.5));
    pCtx.strokeRect(m2px(9.5), m2pxY(5.5), m2px(0.8), m2pxY(0.5));
    pCtx.fillRect(m2px(11.7), m2pxY(5.5), m2px(0.8), m2pxY(0.5));
    pCtx.strokeRect(m2px(11.7), m2pxY(5.5), m2px(0.8), m2pxY(0.5));

    // Bathroom (0-4, 4-9)
    // Tub
    pCtx.beginPath(); pCtx.arc(m2px(2), m2pxY(7), m2px(1), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();
    // Toilet
    pCtx.fillRect(m2px(0.5), m2pxY(5.5), m2px(0.8), m2pxY(1));
    pCtx.strokeRect(m2px(0.5), m2pxY(5.5), m2px(0.8), m2pxY(1));
    // Sink
    pCtx.beginPath(); pCtx.arc(m2px(3.5), m2pxY(7), m2px(0.6), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();

    // Study (4-8, 4-9)
    // Desk
    pCtx.fillRect(m2px(5.5), m2pxY(5.5), m2px(1), m2pxY(2));
    pCtx.strokeRect(m2px(5.5), m2pxY(5.5), m2px(1), m2pxY(2));
    // Chair
    pCtx.beginPath(); pCtx.arc(m2px(6.5), m2pxY(6.5), m2px(0.6), 0, Math.PI*2); pCtx.fill(); pCtx.stroke();

    // 2d. Labels
    pCtx.font = '600 15px ui-monospace, monospace';
    pCtx.fillStyle = 'rgba(244, 236, 220, 0.95)';
    pCtx.textAlign = 'left';
    pCtx.textBaseline = 'top';
    if (pCtx.letterSpacing) pCtx.letterSpacing = '3px';
    pCtx.fillText('LIVING', m2px(0.5), m2pxY(0.5));
    pCtx.fillText('DINING', m2px(4.5), m2pxY(0.5));
    pCtx.fillText('KITCHEN', m2px(8.5), m2pxY(0.5));
    pCtx.fillText('BATHROOM', m2px(0.5), m2pxY(4.5));
    pCtx.fillText('STUDY', m2px(4.5), m2pxY(4.5));
    pCtx.fillText('BEDROOM', m2px(8.5), m2pxY(4.5));

    // 2e. Scale Bar
    pCtx.font = '10px ui-monospace, monospace';
    pCtx.fillText('0m', 0, height - 10);
    pCtx.fillText('14m', width - 30, height - 10);
    pCtx.beginPath();
    pCtx.moveTo(0, height - 15);
    pCtx.lineTo(width, height - 15);
    pCtx.strokeStyle = 'rgba(244, 236, 220, 0.5)';
    pCtx.lineWidth = 1;
    pCtx.stroke();

    // 2f. Dead Corner Marker
    if (!els.mapWrap.classList.contains('locked')) {
      const wx = (weakestX + 0.5) / GRID_W * 14;
      const wy = (weakestY + 0.5) / GRID_H * 9;
      const dx = m2px(wx);
      const dy = m2pxY(wy);
      pCtx.beginPath();
      pCtx.arc(dx, dy, 4, 0, Math.PI * 2);
      pCtx.strokeStyle = 'rgba(244, 236, 220, 0.5)';
      pCtx.setLineDash([2, 2]);
      pCtx.stroke();
      pCtx.setLineDash([]);
      pCtx.fillText('DEAD CORNER', dx + 8, dy);
    }

    // 2g. Vignette
    const grad = pCtx.createRadialGradient(width/2, height/2, height/3, width/2, height/2, height);
    grad.addColorStop(0, 'rgba(22, 32, 46, 0)');
    grad.addColorStop(1, 'rgba(22, 32, 46, 0.18)');
    pCtx.fillStyle = grad;
    pCtx.fillRect(0, 0, width, height);

    cache.plate = plate;
    cache.sig = sig;
    cache.dirty = true;
  }

  // 3. Draw Plate
  ctx.drawImage(cache.plate, 0, 0);

  // 4. Router Object
  const rSize = 34;
  const rH = 22;
  const rx = px - rSize/2;
  const ry = py - rH/2;
  
  // Rings
  const rings = prefersReducedMotion ? 1 : 3;
  const ringPhase = (animTime * 0.05) % (rings * 2);
  for(let i=0; i<rings; i++) {
    const offset = i * 2;
    const progress = ringPhase - offset;
    if(progress > 0 && progress < 1.5) {
      const r = rSize/2 + progress * 90;
      const alpha = (1 - progress) * 0.55;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI*2);
      ctx.strokeStyle = `rgba(255, 179, 64, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Body
  ctx.fillStyle = '#0f1623';
  ctx.strokeStyle = '#f4ecdc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(rx, ry, rSize, rH, 4);
  else ctx.rect(rx, ry, rSize, rH);
  ctx.fill();
  ctx.stroke();

  // Antennas
  ctx.beginPath();
  ctx.moveTo(px - 10, ry + 2);
  ctx.lineTo(px - 12, ry - 8);
  ctx.moveTo(px + 10, ry + 2);
  ctx.lineTo(px + 12, ry - 8);
  ctx.stroke();

  // LEDs
  ctx.fillStyle = '#4ade80';
  ctx.beginPath(); ctx.arc(px - 8, ry + 10, 2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath(); ctx.arc(px, ry + 10, 2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.arc(px + 8, ry + 10, 2, 0, Math.PI*2); ctx.fill();

  // Drag Affordance
  if (isDragging) {
    ctx.beginPath();
    ctx.arc(px, py, rSize/2 + 5, 0, Math.PI*2);
    ctx.strokeStyle = 'rgba(244, 236, 220, 0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 5. Neighbor Router
  if (neighborOn) {
    const nx = m2px(13.7);
    const ny = m2pxY(4.5);
    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = '#f4ecdc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(nx - 10, ny - 8, 20, 16, 2);
    else ctx.rect(nx - 10, ny - 8, 20, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('NEIGHBOR · CH 6', nx - 12, ny + 12);
  }

};

function animate() {
  if (!state.isDragging && document.visibilityState === 'visible') {
    state.animTime += 0.05;
  }
  draw();
  // Only update stats when dirty (on state change)
  if (cache.dirty) updateStats();
  state.animFrame = requestAnimationFrame(animate);
}

// --- INTERACTIONS ---

function setRouterFromPercent(xPct, yPct) {
  // Router-x slider sets only x, router-y only y
  state.router.x = (xPct / 100) * 14;
  state.router.y = (yPct / 100) * 9;
  
  // Sync both sliders separately
  els.routerX.value = xPct;
  els.routerY.value = yPct;
}

function handleDrag(e) {
  if (!state.isDragging) return;
  e.preventDefault();
  
  const rect = els.plan.getBoundingClientRect();
  let clientX = e.clientX;
  let clientY = e.clientY;
  
  if (e.touches && e.touches.length > 0) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  }

  let x = (clientX - rect.left) / rect.width * 14;
  let y = (clientY - rect.top) / rect.height * 9;

  x = Math.max(0.1, Math.min(13.9, x));
  y = Math.max(0.1, Math.min(8.9, y));

  state.router.x = x;
  state.router.y = y;

  // Update sliders separately
  const px = Math.round((x / 14) * 100);
  const py = Math.round((y / 9) * 100);
  els.routerX.value = px;
  els.routerY.value = py;

  // Show current coverage % and tip based on coverage (not signal at router position)
  const sig = calculateSignal(x, y);
  let tip = "";
  if (sig >= -67) tip = "Great coverage!";
  else if (sig >= -75) tip = "Usable signal.";
  else tip = "Dead zone detected.";

  els.dragResult.textContent = `Coverage: ${Math.round((sig + 75) / 2)}%. ${tip}`;
}

// Fix: pointerup handler missing event parameter
function handlePointerUp(e) {
  state.isDragging = false;
  els.plan.releasePointerCapture(e.pointerId);
}

// Event Listeners

// Guess Buttons
// Fix 2026-12-20: evaluate whole-apartment coverage with the router AT each
// candidate spot (old code measured signal at the spot with the router already
// in the corner, so "Corner" always won, and lowercase type never matched name).
const GUESS_SPOTS = {
  corner: { x: 1.2, y: 1.2, label: 'the corner by the door' },
  center: { x: 7, y: 4.5, label: 'the center hall' },
  tv: { x: 2.5, y: 7.5, label: 'next to the TV' }
};

function coverageAtSpot(spot) {
  const ox = state.router.x, oy = state.router.y;
  state.router.x = spot.x; state.router.y = spot.y;
  let covered = 0;
  for (let gx = 0; gx < GRID_W; gx++) {
    for (let gy = 0; gy < GRID_H; gy++) {
      if (calculateSignal((gx / GRID_W) * 14, (gy / GRID_H) * 9) >= -67) covered++;
    }
  }
  state.router.x = ox; state.router.y = oy;
  return Math.round((covered / (GRID_W * GRID_H)) * 100);
}

els.btns.guess.forEach(btn => {
  btn.addEventListener('click', () => {
    const pick = btn.dataset.guess;
    const results = Object.entries(GUESS_SPOTS).map(([key, spot]) => ({
      key, label: spot.label, coverage: coverageAtSpot(spot)
    }));
    const best = results.reduce((a, b) => (b.coverage > a.coverage ? b : a));
    const mine = results.find(r => r.key === pick);

    els.mapWrap.classList.remove('locked');
    els.guessResult.textContent = pick === best.key
      ? `You got it! With the router in ${best.label}, ${best.coverage}% of the apartment gets a strong signal.`
      : `Not quite. ${mine.label[0].toUpperCase() + mine.label.slice(1)} covers ${mine.coverage}% of the apartment, but ${best.label} covers ${best.coverage}%.`;

    els.btns.guess.forEach(b => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
  });
});

// Material Buttons
els.btns.material.forEach(btn => {
  btn.addEventListener('click', () => {
    state.material = btn.dataset.material;
    els.btns.material.forEach(b => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
    
    // Update stats first, then read coverage for the message
    cache.dirty = true;
    updateStats();
    const cov = els.coverage.textContent;
    els.wallsResult.textContent = `Material changed to ${state.material}. Coverage: ${cov}`;
  });
});

// Freq Buttons
els.btns.freq.forEach(btn => {
  btn.addEventListener('click', () => {
    state.freq = parseFloat(btn.dataset.freq);
    els.btns.freq.forEach(b => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
    els.wallsResult.textContent = `Frequency changed. Speed/Reach bars updated.`;
  });
});

// Scenario Buttons
els.btns.scenario.forEach(btn => {
  btn.addEventListener('click', () => {
    state.scenario = parseInt(btn.dataset.scenario);
    els.btns.scenario.forEach(b => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
    
    els.challengeResult.textContent = `Scenario ${state.scenario} active. Check challenge-result for target.`;
    els.challengeResult.className = "info result";
  });
});

// Quiz
els.btns.quiz.forEach(btn => {
  btn.addEventListener('click', () => {
    const ans = btn.dataset.quiz;
    if (ans === 'b') {
      els.quizResult.textContent = "Correct! Move router toward center/off floor; 5GHz has shorter reach.";
      els.quizResult.className = "success result";
    } else {
      els.quizResult.textContent = "Incorrect. Stronger router still blocked by walls; 5GHz shorter reach.";
      els.quizResult.className = "error result";
    }
  });
});

// Sliders - sync x and y separately
els.routerX.addEventListener('input', (e) => {
  setRouterFromPercent(parseInt(e.target.value), els.routerY.value);
});
els.routerY.addEventListener('input', (e) => {
  setRouterFromPercent(els.routerX.value, parseInt(e.target.value));
});

// Channel Slider
els.channel.addEventListener('input', (e) => {
  state.channel = parseInt(e.target.value);
  els.channelOut.textContent = state.channel;
  
  if (state.neighborOn) {
    const diff = Math.abs(state.channel - 6);
    const overlap = Math.max(0, 1 - diff / 5);
    if (overlap > 0) {
      els.channelResult.textContent = `Warning: Channel ${state.channel} overlaps with neighbor (6). Quality will drop.`;
      els.channelResult.className = "error result";
    } else {
      els.channelResult.textContent = "Good choice! No channel overlap with neighbor.";
      els.channelResult.className = "success result";
    }
  } else {
    els.channelResult.textContent = "Neighbor router is off. Channel choice doesn't matter yet.";
    els.channelResult.className = "info result";
  }
});

// Neighbor Checkbox
els.neighborOn.addEventListener('change', (e) => {
  state.neighborOn = e.target.checked;
  if (state.neighborOn) {
    els.channelResult.textContent = "Neighbor router is ON. Try channel 1 or 11 to avoid interference.";
    els.channelResult.className = "warning result";
    cache.dirty = true; // Invalidate cache when neighbor changes
  } else {
    els.channelResult.textContent = "Neighbor router is OFF. You are clear.";
    els.channelResult.className = "info result";
    cache.dirty = true;
  }
});

// Dragging
els.plan.addEventListener('pointerdown', (e) => {
  state.isDragging = true;
  els.plan.setPointerCapture(e.pointerId);
});
els.plan.addEventListener('pointermove', handleDrag);
els.plan.addEventListener('pointerup', handlePointerUp);
els.plan.addEventListener('pointercancel', () => {
  state.isDragging = false;
});

// --- INIT ---
els.btns.material[1].setAttribute('aria-pressed', 'true'); // Brick
els.btns.freq[0].setAttribute('aria-pressed', 'true'); // 2.4
els.routerX.value = 8;
els.routerY.value = 8;
els.channelOut.textContent = 6;

// Start Loop
animate();

// === PATCH B: progress + reveal + animated numbers ===
const markDirty = () => { cache.dirty = true; cache.sig = ''; };

const stages = ['stage-1','stage-2','stage-3','stage-4','stage-5'].map(id=>document.getElementById(id)).filter(Boolean);
const progressEls = document.querySelectorAll('ol.progress li');
let currentStageIndex = 0;

const updateProgress = () => {
    stages.forEach((stage, index) => {
        if (stage.classList.contains('in-view')) currentStageIndex = index;
    });
    progressEls.forEach((li, index) => {
        li.classList.remove('done', 'active');
        if (index < currentStageIndex) li.classList.add('done');
        else if (index === currentStageIndex) li.classList.add('active');
    });
};

if (!prefersReducedMotion) {
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('in-view');
                updateProgress();
            }
        });
    }, { threshold: 0.15, rootMargin: '0px 0px -45% 0px' });
    stages.forEach(stage => { stage.classList.add('reveal-init'); observer.observe(stage); });
} else {
    stages.forEach(stage => stage.classList.add('in-view'));
    progressEls[0].classList.add('active');
}

const animating = new WeakSet();
const lastSet = new Map();

const tweenValue = (el, targetVal, suffix = '') => {
    if (animating.has(el) || el.textContent === lastSet.get(el)) return;
    animating.add(el);
    const startVal = parseInt(lastSet.get(el)) || 0;
    const startTime = performance.now();
    const duration = 450;
    const ease = t => 1 - Math.pow(1 - t, 3);

    const step = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const current = Math.round(startVal + (targetVal - startVal) * ease(progress));
        el.textContent = current + suffix;
        lastSet.set(el, el.textContent);
        if (progress < 1) requestAnimationFrame(step);
        else animating.delete(el);
    };
    requestAnimationFrame(step);
};

const mo = new MutationObserver((mutations) => {
    mutations.forEach(m => {
        m.addedNodes.forEach(node => {
            if (node.nodeType === 3) {
                const text = node.textContent;
                const match = text.match(/^(\d+)(%?)$/);
                if (match) tweenValue(node.parentElement, parseInt(match[1]), match[2]);
            }
        });
        if (m.type === 'characterData') {
            const text = m.target.textContent;
            const match = text.match(/^(\d+)(%?)$/);
            if (match) tweenValue(m.target.parentElement, parseInt(match[1]), match[2]);
        }
    });
});

if (!prefersReducedMotion) [els.coverage, els.usable, els.dead, els.quality].forEach(el => {
    if (el) mo.observe(el, { childList: true, characterData: true, subtree: true });
});
