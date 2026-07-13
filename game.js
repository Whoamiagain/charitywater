const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const scoreValue = document.querySelector('.score-value');
const livesPanel = document.querySelector('.lives-panel');
const powerupTracker = document.getElementById('powerup-tracker');
const appShell = document.querySelector('.app-shell');
const startButton = document.getElementById('begin-game');
const startScreen = document.getElementById('start-screen');
const missionSummary = document.getElementById('mission-summary');
const finalScoreElement = document.querySelector('.final-score');
const highScoreValue = document.querySelector('.high-score-value');
const resetButton = document.getElementById('reset-game');
// Toggle to show obstacle hitboxes and puddle polygons for debugging
const DEBUG_DRAW_HITBOXES = false;

const sounds = {
  collect: new Audio('assets/collect.mp3'),
  damage: new Audio('assets/damage.mp3'),
  click: new Audio('assets/click.mp3'),
};

const MILESTONES = [
  { score: 20, message: '💧 Surveying the Ground!' },
  { score: 50, message: '🚀 Pipeline System Moving Fast!' },
  { score: 100, message: '✨ Halfway There! Delivering Clean Water!' },
  { score: 200, message: '🌟 Engineering Marvel Unlocked!' },
];

const DIFFICULTY_CONFIG = {
  easy: { speedMultiplier: 0.85, spawnRateModifier: 0.7, scoreGoal: 15 },
  normal: { speedMultiplier: 1.0, spawnRateModifier: 1.0, scoreGoal: 25 },
  hard: { speedMultiplier: 1.35, spawnRateModifier: 1.4, scoreGoal: 40 },
};

const state = {
  score: 0,
  lives: 3,
  gameSpeed: 4,
  isGameStarted: false,
  isGameOver: false,
  isVerticalMode: false,
  currentDifficulty: 'normal',
  activeShield: false,
  shieldTimer: null,
  shieldExpires: 0,
  activeSlowdown: false,
  slowdownExpires: 0,
  activeMultiplier: false,
  multiplierExpires: 0,
  tip: {
    x: 100,
    y: 240,
    vx: 4,
    vy: 2,
  },
  trail: [],
  ripples: [],
  confetti: [],
  objects: [],
  nextObjectX: 900,
  scoreFlashFrames: 0,
  damageFlashFrames: 0,
  healFlashFrames: 0,
  viewportOffset: 0,
  nextSpeedThreshold: 100,
  animationFrameId: null,
};

function setDifficulty(difficulty) {
  const normalizedDifficulty = DIFFICULTY_CONFIG[difficulty] ? difficulty : 'normal';
  state.currentDifficulty = normalizedDifficulty;

  document.querySelectorAll('.diff-btn').forEach((button) => {
    button.classList.toggle('active', button.dataset.diff === normalizedDifficulty);
  });
}

function resizeCanvas() {
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.floor(rect.width * ratio);
  canvas.height = Math.floor(rect.height * ratio);
  state.isVerticalMode = canvas.height > canvas.width;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}

function gameToScreen(x) {
  return x - state.viewportOffset;
}

function addRipple(x, y) {
  state.ripples.push({
    x,
    y,
    start: performance.now(),
    duration: 150,
  });
}

function triggerConfetti() {
  const centerX = canvas.clientWidth / 2;
  const centerY = canvas.clientHeight / 2;
  const colors = ['#ffc907', '#2ecc71', '#3498db', '#e74c3c', '#9b59b6'];

  for (let index = 0; index < 100; index += 1) {
    state.confetti.push({
      x: centerX,
      y: centerY,
      vx: randomRange(-4, 4),
      vy: randomRange(-8, -2),
      color: colors[Math.floor(Math.random() * colors.length)],
      size: randomRange(4, 8),
      rotation: randomRange(0, Math.PI * 2),
      rotationSpeed: randomRange(-0.25, 0.25),
      opacity: 1,
    });
  }
}

function drawConfetti() {
  if (!state.confetti.length) {
    return;
  }

  const gravity = 0.12;

  for (let index = state.confetti.length - 1; index >= 0; index -= 1) {
    const particle = state.confetti[index];

    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += gravity;
    particle.rotation += particle.rotationSpeed;
    particle.opacity -= 0.01;

    if (particle.opacity <= 0) {
      state.confetti.splice(index, 1);
      continue;
    }

    ctx.save();
    ctx.translate(particle.x, particle.y);
    ctx.rotate(particle.rotation);
    ctx.globalAlpha = particle.opacity;
    ctx.fillStyle = particle.color;
    ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
    ctx.restore();
  }
}

function showMilestoneAlert(message) {
  const milestoneAlert = document.getElementById('milestone-alert');
  if (!milestoneAlert) {
    return;
  }

  milestoneAlert.textContent = message;
  milestoneAlert.classList.add('show');

  window.clearTimeout(milestoneAlert.hideTimeout);
  milestoneAlert.hideTimeout = window.setTimeout(() => {
    milestoneAlert.classList.remove('show');
  }, 2500);
}

function updateScore(value) {
  state.score += value;
  scoreValue.textContent = state.score;
  state.scoreFlashFrames = 5;

  const milestone = MILESTONES.find((entry) => entry.score === state.score);
  if (milestone) {
    showMilestoneAlert(milestone.message);
  }

  if (state.score >= state.nextSpeedThreshold) {
    state.gameSpeed *= 1.1;
    state.nextSpeedThreshold += 100;
  }
}

function updateLivesUI() {
  const lives = Math.max(0, state.lives);
  // Keep the DOM element for accessibility, but do not render text/emoji hearts.
  if (livesPanel) {
    livesPanel.innerHTML = '';
    livesPanel.setAttribute('aria-label', `Lives: ${lives}`);
    livesPanel.setAttribute('data-lives', String(lives));
  }
}

function updatePowerUpUI() {
  if (!powerupTracker) {
    return;
  }

  const now = performance.now();
  const entries = [];

  if (state.activeShield && state.shieldExpires > now) {
    const seconds = Math.max(0, Math.ceil((state.shieldExpires - now) / 1000));
    entries.push({
      label: 'Shield',
      color: '#ffc907',
      icon: '🛡',
      time: seconds,
    });
  }

  if (state.activeSlowdown && state.slowdownExpires > now) {
    const seconds = Math.max(0, Math.ceil((state.slowdownExpires - now) / 1000));
    entries.push({
      label: 'Slow',
      color: '#00B2A9',
      icon: '🐚',
      time: seconds,
    });
  }

  if (state.activeMultiplier && state.multiplierExpires > now) {
    const seconds = Math.max(0, Math.ceil((state.multiplierExpires - now) / 1000));
    entries.push({
      label: 'x2',
      color: '#FF6B6B',
      icon: '×',
      time: seconds,
    });
  }

  powerupTracker.innerHTML = entries.map((entry) => `
    <span class="powerup-badge" style="border-color: ${entry.color}; color: ${entry.color};">
      ${entry.icon} <strong>${entry.label}</strong> <span>${entry.time}s</span>
    </span>
  `).join('');
}



function drawJerryCans() {
  livesPanel.innerHTML = '';

  for (let i = 0; i < 3; i++) {
    const img = document.createElement('img');
    img.src = './assets/jerry-can.png'; 
    img.alt = 'Jerry Can Life Icon';
    img.style.width = '20px';
    img.style.height = 'auto';
    img.style.marginLeft = '8px';
    img.style.transition = 'opacity 0.3s ease, filter 0.3s ease';
    if (i >= state.lives) {
      img.style.opacity = '0.25';
      img.style.filter = 'grayscale(100%)';
    } else {
      img.style.opacity = '1';
      img.style.filter = 'none';
    }

    livesPanel.appendChild(img);
  }
}

  function computePuddleVertices(object) {
    const pointCount = object.puddlePoints ? object.puddlePoints.length : 6;
    const centerX = object.x + object.width / 2;
    const centerY = object.y + object.height / 2;
    const baseRadius = Math.min(object.width, object.height) * 0.45;
    const scalarValues = object.puddlePoints || Array.from({ length: pointCount }, () => 1);
    const pts = [];
    for (let i = 0; i < pointCount; i += 1) {
      const angle = (i / pointCount) * Math.PI * 2;
      const scalar = scalarValues[i] ?? 1;
      const r = baseRadius * scalar;
      pts.push({ x: centerX + Math.cos(angle) * r, y: centerY + Math.sin(angle) * r });
    }
    return pts;
  }

  function pointInPolygon(x, y, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].x, yi = polygon[i].y;
      const xj = polygon[j].x, yj = polygon[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 0.0000001) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function distancePointToQuadratic(px, py, x0, y0, cx, cy, x1, y1) {
    // Sample the quadratic bezier curve and return minimal distance to point
    const steps = 36;
    let minSq = Infinity;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      const bx = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const by = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      const dx = bx - px;
      const dy = by - py;
      const sq = dx * dx + dy * dy;
      if (sq < minSq) minSq = sq;
    }
    return Math.sqrt(minSq);
  }

  function pointNearPuddleBoundary(px, py, object, tolerance = 8) {
    const points = object.puddleVertices || computePuddleVertices(object);
    const n = points.length;
    if (n < 3) return false;

    // compute mids array (endpoints of each quadratic segment)
    const mids = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % n];
      mids[i] = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    // iterate segments: start = (i==0 ? points[0] : mids[i-1]), control = points[i], end = mids[i]
    for (let i = 0; i < n; i += 1) {
      const start = i === 0 ? points[0] : mids[i - 1];
      const control = points[i];
      const end = mids[i];
      const d = distancePointToQuadratic(px, py, start.x, start.y, control.x, control.y, end.x, end.y);
      if (d <= tolerance) return true;
    }

    return false;
  }
function triggerShield() {
  state.activeShield = true;
  state.shieldExpires = performance.now() + 5000;

  if (state.shieldTimer) {
    clearTimeout(state.shieldTimer);
  }

  state.shieldTimer = setTimeout(() => {
    state.activeShield = false;
    state.shieldTimer = null;
  }, 5000);
}

function triggerDamage() {
  state.damageFlashFrames = 8;
  appShell.classList.add('canvas-shake');

  window.setTimeout(() => {
    appShell.classList.remove('canvas-shake');
  }, 300);
}

function spawnObject() {
  const difficultySettings = DIFFICULTY_CONFIG[state.currentDifficulty];
  const sizeScale = difficultySettings.speedMultiplier >= 1 ? 1.05 : 0.95;
  const roll = Math.random();
  const powerupTypes = ['shield', 'slowdown', 'multiplier'];
  let type;

  if (roll < 0.45) {
    type = 'aquifer';
  } else if (roll < 0.8) {
    type = 'obstacle';
  } else {
    type = powerupTypes[Math.floor(Math.random() * powerupTypes.length)];
  }

  const width = type === 'shield' || type === 'slowdown' || type === 'multiplier'
    ? 32 * sizeScale
    : randomRange(80, 140) * sizeScale;
  const height = type === 'shield' || type === 'slowdown' || type === 'multiplier'
    ? 32 * sizeScale
    : randomRange(60, 110) * sizeScale;
  const canvasWidth = canvas.width / (window.devicePixelRatio || 1);
  const canvasHeight = canvas.height / (window.devicePixelRatio || 1);
  const minY = 80;
  const maxY = canvasHeight - height - 80;
  const x = state.isVerticalMode
    ? randomRange(0, Math.max(0, canvasWidth - width))
    : state.nextObjectX;
  const y = state.isVerticalMode
    ? canvasHeight
    : randomRange(minY, Math.max(minY, maxY));

  const puddleData = (type === 'obstacle' || type === 'aquifer')
    ? { puddlePoints: Array.from({ length: 6 }, () => randomRange(0.75, 1.25)) }
    : {};

  state.objects.push({
    type,
    x,
    y,
    width,
    height,
    collected: false,
    ...puddleData,
  });

  // compute and store puddle vertices in game coordinates for consistent collision checks
  const pushed = state.objects[state.objects.length - 1];
  if (pushed.puddlePoints) {
    pushed.puddleVertices = computePuddleVertices(pushed);
  }

  if (!state.isVerticalMode) {
    state.nextObjectX += 220 + randomRange(80, 160);
  }
}

function ensureObjects() {
  const spawnAhead = canvas.width * 1.6;
  while (state.nextObjectX < state.tip.x + spawnAhead) {
    spawnObject();
  }
}

function isIntersectingTip(obj) {
  const tipX = state.tip.x;
  const tipY = state.tip.y;

  if (state.isVerticalMode) {
    return (
      tipX >= obj.x &&
      tipX <= obj.x + obj.width &&
      tipY >= obj.y &&
      tipY <= obj.y + obj.height
    );
  }

  if (obj.type === 'obstacle' || obj.type === 'aquifer') {
    // Primary collision: the tip center lies on (near) the quadratic boundary used to draw the puddle
    if (pointNearPuddleBoundary(tipX, tipY, obj, 3)) {
      return true;
    }

    // Optional fallback: tip inside polygon (counts as collision too)
    const polygon = obj.puddleVertices || computePuddleVertices(obj);
    if (pointInPolygon(tipX, tipY, polygon)) {
      return true;
    }

    return false;
  }

  return (
    tipX >= obj.x &&
    tipX <= obj.x + obj.width &&
    tipY >= obj.y &&
    tipY <= obj.y + obj.height
  );
}

function collectObject(obj) {
  obj.collected = true;

  if (obj.type === 'aquifer') {
    const difficultySettings = DIFFICULTY_CONFIG[state.currentDifficulty];
    const scoreAmount = Math.round((state.activeMultiplier ? 20 : 10));
    updateScore(scoreAmount);
  }

  if (obj.type === 'jerrycan' || obj.type === 'shield') {
    triggerShield();
  }

  if (obj.type === 'obstacle') {
    if (state.activeShield !== true) {
      sounds.damage.play();
      state.lives -= 1;
      updateLivesUI();
      triggerDamage();
    }
  }
}

function handleInput() {
  if (state.isVerticalMode) {
    state.tip.vx = -state.tip.vx;
  } else {
    state.tip.vy = -state.tip.vy;
  }
  addRipple(gameToScreen(state.tip.x), state.tip.y);
}

function onInputEvent(event) {
  if (!state.isGameStarted || state.isGameOver) {
    return;
  }

  if (event.type === 'keydown' && event.code !== 'Space') {
    return;
  }

  event.preventDefault();
  handleInput();
}

function updateViewport() {
  state.viewportOffset = Math.max(0, state.tip.x - canvas.width * 0.3);
}

function updatePipeline(deltaTime) {
  state.tip.x += state.gameSpeed * (deltaTime / 16);
  state.tip.y += state.tip.vy * (deltaTime / 16);

  const padding = 24;
  const minY = padding;
  const maxY = canvas.height / (window.devicePixelRatio || 1) - padding;

  if (state.tip.y <= minY || state.tip.y >= maxY) {
    state.tip.y = clamp(state.tip.y, minY, maxY);
    state.tip.vy = -state.tip.vy;
  }

  state.trail.push({ x: state.tip.x, y: state.tip.y });

  const maxTrailLength = 180;
  if (state.trail.length > maxTrailLength) {
    state.trail.shift();
  }
}

function updateObjects() {
  const viewportLeft = state.viewportOffset;
  const difficultySettings = DIFFICULTY_CONFIG[state.currentDifficulty];
  const rawDifficulty = Math.min(state.score / 1000, 1.0);
  const difficultyFactor = Math.min(
    1.0,
    rawDifficulty <= 0.5 ? rawDifficulty : 0.5 + (rawDifficulty - 0.5) * 1.5
  );

  const baseSpeed = 4 * difficultySettings.speedMultiplier;
  state.gameSpeed = baseSpeed + difficultyFactor * 4.5;

  state.objects.forEach((object) => {
    if (state.isVerticalMode) {
      object.y -= state.gameSpeed;
    }
  });

  state.objects = state.objects.filter((object) => {
    if (state.isVerticalMode) {
      return object.y + object.height >= -80 && !object.collected;
    }
    return object.x + object.width >= viewportLeft && !object.collected;
  });

  const horizon = state.tip.x + canvas.width;
  let lastX = state.objects.length
    ? Math.max(...state.objects.map((object) => object.x))
    : state.tip.x;

  const now = performance.now();
  if (state.activeSlowdown && now >= state.slowdownExpires) {
    state.activeSlowdown = false;
  }
  if (state.activeMultiplier && now >= state.multiplierExpires) {
    state.activeMultiplier = false;
  }

  const targetSpeed = baseSpeed + difficultyFactor * 4.5;
  state.gameSpeed = state.activeSlowdown ? targetSpeed * 0.6 : targetSpeed;

  const minSpacing = (280 - difficultyFactor * 130) / difficultySettings.spawnRateModifier;
  const maxSpacing = (450 - difficultyFactor * 220) / difficultySettings.spawnRateModifier;
  const obstacleExpansion = (3.0 + difficultyFactor * 0.5) * (difficultySettings.speedMultiplier >= 1 ? 1.05 : 0.95);
  const aquiferThreshold = 0.4;
  const obstacleThreshold = aquiferThreshold + 0.4;

  while (state.isVerticalMode ? state.objects.length < 4 : lastX < horizon) {
    const roll = Math.random();
    const powerupTypes = ['shield', 'slowdown', 'multiplier'];
    let type;

    if (Math.random() > 0.97) {
      type = 'wrench';
    } else if (roll < aquiferThreshold) {
      type = 'aquifer';
    } else if (roll < obstacleThreshold) {
      type = 'obstacle';
    } else {
      type = powerupTypes[Math.floor(Math.random() * powerupTypes.length)];
    }

    const isPowerup = type === 'shield' || type === 'slowdown' || type === 'multiplier' || type === 'wrench';
    const baseWidth = isPowerup ? 32 : randomRange(80, 140);
    const baseHeight = isPowerup ? 32 : randomRange(60, 110);
    const width = type === 'wrench'
      ? 40
      : type === 'aquifer'
        ? Math.round(baseWidth * 0.7)
        : type === 'obstacle'
          ? Math.round(50 * obstacleExpansion)
          : baseWidth;
    const height = type === 'wrench'
      ? 40
      : type === 'aquifer'
        ? Math.round(baseHeight * 0.7)
        : type === 'obstacle'
          ? Math.round(50 * obstacleExpansion)
          : baseHeight;
    const gap = randomRange(minSpacing, maxSpacing);
    const canvasWidth = canvas.width / (window.devicePixelRatio || 1);
    const canvasHeight = canvas.height / (window.devicePixelRatio || 1);
    const x = state.isVerticalMode
      ? randomRange(0, Math.max(0, canvasWidth - width))
      : lastX + gap;
    const minY = 60;
    const maxPlayableY = canvasHeight - 80 - height;
    const y = state.isVerticalMode
      ? canvasHeight
      : randomRange(minY, Math.max(minY, maxPlayableY));

    const puddleData = (type === 'obstacle' || type === 'aquifer')
      ? { puddlePoints: Array.from({ length: 6 }, () => randomRange(0.75, 1.25)) }
      : {};

    state.objects.push({
      type,
      x,
      y,
      width,
      height,
      collected: false,
        ...puddleData,
    });

    // If puddle data exists, precompute and store the polygon vertices in game coordinates
    const newObj = state.objects[state.objects.length - 1];
    if (newObj.puddlePoints) {
      newObj.puddleVertices = computePuddleVertices(newObj);
    }

    lastX = x;
  }
}

function checkCollisions() {
  const now = performance.now();

  for (let i = state.objects.length - 1; i >= 0; i--) {
    const object = state.objects[i];
    if (!object.collected && isIntersectingTip(object)) {
      object.collected = true;

      if (object.type === 'wrench') {
        sounds.collect.play();
        if (state.lives < 3) {
          state.healFlashFrames = 20;
        }
        state.lives = Math.min(state.lives + 1, 3);
        updateLivesUI();
        state.objects.splice(i, 1);
        continue;
      }

      if (object.type === 'slowdown') {
        sounds.collect.play();
        state.activeSlowdown = true;
        state.slowdownExpires = now + 6000;
        continue;
      }

      if (object.type === 'multiplier') {
        sounds.collect.play();
        state.activeMultiplier = true;
        state.multiplierExpires = now + 5000;
        continue;
      }

      collectObject(object);
    }
  }
}

function drawPuddle(object, x, y) {
  const centerX = x + object.width / 2;
  const centerY = y + object.height / 2;
  const radius = Math.min(object.width, object.height) * 0.45;
  const pointCount = 6;
  const points = [];

  for (let index = 0; index < pointCount; index += 1) {
    const angle = (index / pointCount) * Math.PI * 2;
    const scalar = object.puddlePoints?.[index] ?? 1;
    const pointRadius = radius * scalar;
    points.push({
      x: centerX + Math.cos(angle) * pointRadius,
      y: centerY + Math.sin(angle) * pointRadius,
    });
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  for (let index = 1; index <= pointCount; index += 1) {
    const current = points[index % pointCount];
    const previous = points[(index - 1) % pointCount];
    const midX = (previous.x + current.x) / 2;
    const midY = (previous.y + current.y) / 2;
    ctx.quadraticCurveTo(previous.x, previous.y, midX, midY);
  }

  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawObjects() {
  state.objects.forEach((object) => {
    const x = gameToScreen(object.x);
    const y = object.y;

    if (x + object.width < 0 || x > canvas.width) {
      return;
    }

    ctx.save();
      if (object.type === 'aquifer') {
      ctx.fillStyle = 'rgba(98, 182, 255, 0.22)';
      ctx.strokeStyle = 'rgba(98, 182, 255, 0.9)';
      ctx.lineWidth = 2;
    } else if (object.type === 'obstacle') {
      ctx.fillStyle = '#1a1a1a';
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = 2;
    } else if (object.type === 'slowdown') {
      ctx.fillStyle = '#00B2A9';
      ctx.strokeStyle = '#00B2A9';
    } else if (object.type === 'multiplier') {
      ctx.fillStyle = '#FF6B6B';
      ctx.strokeStyle = '#FF6B6B';
    } else {
      ctx.fillStyle = '#ffc907';
      ctx.strokeStyle = '#ffc907';
    }

    if (object.type === 'shield') {
      ctx.beginPath();
      ctx.moveTo(x + object.width * 0.5, y);
      ctx.lineTo(x + object.width * 0.9, y + object.height * 0.25);
      ctx.lineTo(x + object.width * 0.82, y + object.height * 0.75);
      ctx.lineTo(x + object.width * 0.18, y + object.height * 0.75);
      ctx.lineTo(x + object.width * 0.1, y + object.height * 0.25);
      ctx.closePath();
      ctx.fill();
    } else if (object.type === 'slowdown') {
      ctx.beginPath();
      ctx.arc(x + object.width / 2, y + object.height / 2, Math.min(object.width, object.height) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (object.type === 'multiplier') {
      ctx.beginPath();
      ctx.moveTo(x + object.width * 0.5, y);
      ctx.lineTo(x + object.width, y + object.height * 0.5);
      ctx.lineTo(x + object.width * 0.5, y + object.height);
      ctx.lineTo(x, y + object.height * 0.5);
      ctx.closePath();
      ctx.fill();
    } else if (object.type === 'wrench') {
      ctx.fillStyle = '#2ECC71';
      ctx.beginPath();
      ctx.arc(x + object.width / 2, y + object.height / 2, Math.min(object.width, object.height) * 0.5, 0, Math.PI * 2);
      ctx.fill();
      
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      const centerX = x + object.width / 2;
      const centerY = y + object.height / 2;
      const crossRadius = Math.min(object.width, object.height) * 0.25;
      
      ctx.beginPath();
      ctx.moveTo(centerX - crossRadius, centerY);
      ctx.lineTo(centerX + crossRadius, centerY);
      ctx.stroke();
      
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - crossRadius);
      ctx.lineTo(centerX, centerY + crossRadius);
      ctx.stroke();
    } else if (object.type === 'obstacle' || object.type === 'aquifer') {
      drawPuddle(object, x, y);
      if (DEBUG_DRAW_HITBOXES && object.puddleVertices) {
        // draw polygon outline (screen coordinates)
        ctx.save();
        ctx.strokeStyle = 'rgba(255,48,48,0.95)';
        ctx.fillStyle = 'rgba(255,48,48,0.08)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        const poly = object.puddleVertices;
        ctx.beginPath();
        ctx.moveTo(gameToScreen(poly[0].x), poly[0].y);
        for (let i = 1; i <= poly.length; i += 1) {
          const current = poly[i % poly.length];
          const previous = poly[(i - 1) % poly.length];
          const midX = (previous.x + current.x) / 2;
          const midY = (previous.y + current.y) / 2;
          ctx.quadraticCurveTo(gameToScreen(previous.x), previous.y, gameToScreen(midX), midY);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // draw vertex handles
        ctx.fillStyle = 'rgba(255,48,48,0.95)';
        for (const p of poly) {
          ctx.beginPath();
          ctx.arc(gameToScreen(p.x), p.y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    } else {
      ctx.fillRect(x, y, object.width, object.height);
      ctx.strokeRect(x, y, object.width, object.height);
    }

    ctx.restore();
  });
}

function drawPipeline() {
  if (state.trail.length < 2) {
    return;
  }

  const strokeColor = state.scoreFlashFrames > 0 ? '#17f3ff' : '#1a1a1a';
  const tipX = gameToScreen(state.tip.x);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (state.activeShield) {
    ctx.strokeStyle = '#ffc907';
    ctx.lineWidth = 18;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(gameToScreen(state.trail[0].x), state.trail[0].y);
    for (let index = 1; index < state.trail.length; index += 1) {
      const point = state.trail[index];
      ctx.lineTo(gameToScreen(point.x), point.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(gameToScreen(state.trail[0].x), state.trail[0].y);
  for (let index = 1; index < state.trail.length; index += 1) {
    const point = state.trail[index];
    ctx.lineTo(gameToScreen(point.x), point.y);
  }
  ctx.stroke();

  const haloStyles = [];
  if (state.activeShield) {
    haloStyles.push('#FFC907');
  }
  if (state.activeSlowdown) {
    haloStyles.push('#00B2A9');
  }
  if (state.activeMultiplier) {
    haloStyles.push('#FF6B6B');
  }

  haloStyles.forEach((color, index) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(tipX, state.tip.y, 18 + index * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  });

  ctx.fillStyle = state.activeShield ? '#ffc907' : '#1a1a1a';
  ctx.beginPath();
  ctx.arc(tipX, state.tip.y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDamageOverlay() {
  if (state.damageFlashFrames <= 0) {
    return;
  }

  const alpha = 0.16 * (state.damageFlashFrames / 8);
  ctx.save();
  ctx.fillStyle = `rgba(180, 40, 40, ${alpha})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  state.damageFlashFrames -= 1;
}

function drawHealOverlay() {
  if (state.healFlashFrames <= 0) {
    return;
  }

  ctx.save();
  ctx.fillStyle = 'rgba(46, 204, 113, 0.25)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  state.healFlashFrames -= 1;
}

function drawRipples(now) {
  const remainingRipples = [];

  for (const ripple of state.ripples) {
    const elapsed = now - ripple.start;
    if (elapsed > ripple.duration) {
      continue;
    }

    const progress = elapsed / ripple.duration;
    const radius = 12 + 36 * progress;
    const alpha = 0.4 * (1 - progress);

    ctx.save();
    ctx.strokeStyle = `rgba(34, 119, 255, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gameToScreen(ripple.x), ripple.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    remainingRipples.push(ripple);
  }

  state.ripples = remainingRipples;
}

function updateMissionSummaryDetails() {
  const difficultySettings = DIFFICULTY_CONFIG[state.currentDifficulty];
  const panel = missionSummary.querySelector('.overlay-panel');

  if (!panel) {
    return;
  }

  let goalElement = panel.querySelector('.summary-goal');
  if (!goalElement) {
    goalElement = document.createElement('div');
    goalElement.className = 'summary-goal summary-values';
    const actions = panel.querySelector('.summary-actions');
    if (actions) {
      panel.insertBefore(goalElement, actions);
    } else {
      panel.appendChild(goalElement);
    }
  }

  goalElement.innerHTML = `
    <span class="summary-goal-label">Victory Goal</span>
    <strong class="summary-goal-value">${difficultySettings.scoreGoal}</strong>
  `;
}

function updateMissionSummary() {
  updateMissionSummaryDetails();
  finalScoreElement.textContent = state.score;
  const savedHighScore = Number(window.localStorage.getItem('pipelineRushHighScore') || 0);
  const highScore = Math.max(savedHighScore, state.score);

  if (state.score > savedHighScore) {
    window.localStorage.setItem('pipelineRushHighScore', String(state.score));
  }

  highScoreValue.textContent = highScore;
}

function showMissionSummary() {
  const savedHighScore = Number(window.localStorage.getItem('pipelineRushHighScore') || 0);
  const isNewHighScore = state.score > savedHighScore;

  updateMissionSummary();

  if (isNewHighScore) {
    triggerConfetti();
  }

  missionSummary.hidden = false;
}

function hideMissionSummary() {
  missionSummary.hidden = true;
}

function resetGame() {
  window.cancelAnimationFrame(state.animationFrameId);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (state.shieldTimer) {
    window.clearTimeout(state.shieldTimer);
  }

  state.score = 0;
  state.lives = 3;
  state.gameSpeed = 4 * DIFFICULTY_CONFIG[state.currentDifficulty].speedMultiplier;
  state.isGameOver = false;
  state.activeShield = false;
  state.shieldTimer = null;
  state.shieldExpires = 0;
  state.activeSlowdown = false;
  state.slowdownExpires = 0;
  state.activeMultiplier = false;
  state.multiplierExpires = 0;
  state.nextSpeedThreshold = 100;
  state.objects.length = 0;
  state.ripples.length = 0;
  state.trail.length = 0;
  state.confetti.length = 0;
  state.tip.x = 100;
  state.tip.y = 240;
  state.tip.vx = 4;
  state.tip.vy = 2;
  state.viewportOffset = 0;
  state.scoreFlashFrames = 0;
  state.damageFlashFrames = 0;
  state.healFlashFrames = 0;
  state.nextObjectX = state.tip.x + 900;

  hideMissionSummary();
  updateLivesUI();
  updatePowerUpUI();
  scoreValue.textContent = state.score;

  state.animationFrameId = requestAnimationFrame((timestamp) => {
    lastTime = timestamp;
    state.trail.push({ x: state.tip.x, y: state.tip.y });
    gameLoop(timestamp);
  });
}

let lastTime = 0;
function gameLoop(timestamp) {
  if (!state.isGameStarted) {
    return;
  }

  const deltaTime = Math.min(timestamp - lastTime, 34);
  lastTime = timestamp;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  updateViewport();
  updatePipeline(deltaTime);
  updateObjects();
  checkCollisions();
  drawObjects();
  drawPipeline();
  drawRipples(timestamp);
  drawDamageOverlay();
  drawHealOverlay();
  drawConfetti();
  updatePowerUpUI();
  drawJerryCans();

  if (state.scoreFlashFrames > 0) {
    state.scoreFlashFrames -= 1;
  }

  if (state.activeShield && performance.now() >= state.shieldExpires) {
    state.activeShield = false;
  }

  if (state.lives <= 0) {
    state.isGameOver = true;
    showMissionSummary();
    return;
  }

  state.animationFrameId = requestAnimationFrame(gameLoop);
}

document.querySelectorAll('.diff-btn').forEach((button) => {
  button.addEventListener('click', () => {
    setDifficulty(button.dataset.diff || 'normal');
  });
});

setDifficulty(state.currentDifficulty);

window.addEventListener('resize', resizeCanvas);
window.addEventListener('keydown', onInputEvent, { passive: false });
window.addEventListener('touchstart', onInputEvent, { passive: false });
resetButton.addEventListener('click', () => {
  sounds.click.play();
  resetGame();
});
resetButton.addEventListener('touchstart', (event) => {
  event.preventDefault();
  sounds.click.play();
  resetGame();
}, { passive: false });

function hideStartScreen() {
  startScreen.hidden = true;
  startScreen.style.display = 'none';
}

function startGame() {
  if (state.isGameStarted) {
    return;
  }

  const difficultySettings = DIFFICULTY_CONFIG[state.currentDifficulty];
  state.gameSpeed = 4 * difficultySettings.speedMultiplier;
  state.isGameStarted = true;
  hideStartScreen();
  lastTime = performance.now();
  state.trail.length = 0;
  state.trail.push({ x: state.tip.x, y: state.tip.y });
  state.animationFrameId = requestAnimationFrame(gameLoop);
}

startButton.addEventListener('click', () => {
  sounds.click.play();
  startGame();
});
startButton.addEventListener('touchstart', (event) => {
  event.preventDefault();
  sounds.click.play();
  startGame();
}, { passive: false });

resizeCanvas();
updateLivesUI();
scoreValue.textContent = state.score;
drawJerryCans();