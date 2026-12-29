const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const WIDTH = 960;
const HEIGHT = 540;

let lastTime = 0;
let elapsed = 0;

// Web Audio API procedural sound effects & mute control (Phase 28)
let audioCtx = null;
let isMuted = false;
let lastTickSec = -1;

function ensureAudio() {
  if (isMuted) return null;
  if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtor();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function toggleMute() {
  isMuted = !isMuted;
}

function playTone(freq, duration, type = "sine", volume = 0.06, endFreq = null) {
  const ctxA = ensureAudio();
  if (!ctxA) return;
  const now = ctxA.currentTime;
  const osc = ctxA.createOscillator();
  const gain = ctxA.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
  osc.connect(gain);
  gain.connect(ctxA.destination);
  osc.start(now);
  osc.stop(now + duration);
}

function playTick() {
  playTone(980, 0.025, "square", 0.02, 520);
}

function playGearClick() {
  playTone(320, 0.055, "triangle", 0.06, 160);
}

function playPressureAdjust(dir) {
  playTone(dir >= 0 ? 440 : 280, 0.06, "sine", 0.04, dir >= 0 ? 520 : 220);
}

function playBlowout() {
  playTone(130, 0.55, "sawtooth", 0.14, 34);
  playTone(75, 0.65, "square", 0.08, 22);
}

function playSuccess() {
  playTone(523.25, 0.18, "triangle", 0.07);
  setTimeout(() => playTone(659.25, 0.18, "triangle", 0.07), 110);
  setTimeout(() => playTone(783.99, 0.32, "triangle", 0.08), 220);
}

// Clickable mute/unmute badge rect (top-right inside HUD)
const muteBtnRect = { x: WIDTH - 148, y: 74, w: 98, h: 22 };

// Input state for smooth WASD + Arrow-key directional controls
const keys = { left: false, right: false, up: false, down: false, q: false, e: false };

// Keyboard controls ([Q]/[E] and [-]/[=]) for adjusting manometer pressure (Phase 08)
window.addEventListener("keydown", (e) => {
  const key = e.key;
  if (key === "ArrowLeft" || key === "a" || key === "A") keys.left = true;
  if (key === "ArrowRight" || key === "d" || key === "D") keys.right = true;
  if (key === "ArrowUp" || key === "w" || key === "W") keys.up = true;
  if (key === "ArrowDown" || key === "s" || key === "S") keys.down = true;
  if (key === "q" || key === "Q" || key === "-" || key === "_") keys.q = true;
  if (key === "e" || key === "E" || key === "=" || key === "+") keys.e = true;
  if (key === "m" || key === "M") {
    toggleMute();
    return;
  }
  if (key === "Escape") {
    if (gameState === "playing") gameState = "paused";
    else if (gameState === "paused") gameState = "playing";
    else if (gameState === "howto") gameState = "menu";
    return;
  }
  if (key === "r" || key === "R") {
    if (gameState === "failed" || gameState === "complete" || gameState === "paused" || gameState === "playing") {
      if (gameState !== "playing") resetGame();
      else manometer.targetPressure = 0;
    }
  }
  if (gameState === "menu" && (key === "Enter" || key === " ")) {
    e.preventDefault();
    loadLevel(1);
    return;
  }
  if (gameState === "complete" && (key === "Enter" || key === " ")) {
    e.preventDefault();
    advanceToNextLevel();
  }
  if (gameState !== "failed") {
    if (key === "1") rotateMirror(0);
    if (key === "2") rotateMirror(1);
    if (currentLevel >= 2 && key === "3") rotateMirror(2);
    if (currentLevel >= 2 && key === "4") rotateMirror(3);
  }
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
    e.preventDefault();
  }
});

window.addEventListener("keyup", (e) => {
  const key = e.key;
  if (key === "ArrowLeft" || key === "a" || key === "A") keys.left = false;
  if (key === "ArrowRight" || key === "d" || key === "D") keys.right = false;
  if (key === "ArrowUp" || key === "w" || key === "W") keys.up = false;
  if (key === "ArrowDown" || key === "s" || key === "S") keys.down = false;
  if (key === "q" || key === "Q" || key === "-" || key === "_") keys.q = false;
  if (key === "e" || key === "E" || key === "=" || key === "+") keys.e = false;
});

// Interactive Escapement-Pallet Manometer (Phase 06)
const manometer = {
  cx: WIDTH / 2,
  topY: 84,
  colOffset: 54,     // Distance from center to each U-tube column
  tubeW: 26,
  tubeH: 98,
  pressure: 0,       // Normalized differential [-1.0 (left high) .. +1.0 (right high)]
  pressureVel: 0,    // Velocity of liquid movement for spring-damped sloshing
  targetPressure: 0,
  palletAngle: 0,    // Current rocking angle of the escapement pallet fork
  wavePhase: 0,      // Animated meniscus wave phase
  flowOffset: 0,     // Scroll offset for animated flow inside the U-tube
  isBalanced: true,  // True when both U-tube columns are equalized
  balanceGlow: 1,    // Smoothly animated visual feedback intensity (0..1)
  escapeWheelAngle: 0, // Animated escapement wheel angle (Phase 12)
  transferDir: 0,      // -1: B -> A, 0: locked, +1: A -> B
};

// On-screen brass buttons for mouse pressure control (Phase 08)
const pressureButtons = [
  { id: "dec", label: "−", x: manometer.cx - 88, y: manometer.topY + manometer.tubeH + 22, w: 32, h: 20 },
  { id: "reset", label: "0", x: manometer.cx - 18, y: manometer.topY + manometer.tubeH + 22, w: 36, h: 20 },
  { id: "inc", label: "+", x: manometer.cx + 56, y: manometer.topY + manometer.tubeH + 22, w: 32, h: 20 },
];

function getCanvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    mx: (e.clientX - rect.left) * (WIDTH / rect.width),
    my: (e.clientY - rect.top) * (HEIGHT / rect.height),
  };
}

// Level configuration (Phase 17: Level 1 introductory pocketwatch simulation)
const LEVELS = {
  1: {
    name: "Intro Chamber",
    nodes: 2,
    tanks: 2,
    slippingCoils: 0, // No active slipping mainspring coils in Level 1
    timeLimit: 120,
    startPressure: 0.28, // Gentle initial imbalance to equalize
    mirrorStart: [0, 0],
    mirrorTargets: [7, 5], // M1 -> 315° NE, M2 -> 225° NW
  },
  2: {
    name: "High-Pressure Finale",
    nodes: 2,
    tanks: 2,
    slippingCoils: 1, // Active oscillating pressure surge in Level 2
    coilAmp: 0.17,    // Slightly stronger yet achievable pressure drift
    coilFreq: 0.72,   // Faster oscillation speed (rad/s)
    timeLimit: 90,
    startPressure: -0.52,
    mirrorStart: [2, 2, 2, 2],
    mirrorTargets: [7, 5, 0, 4],
  },
  3: {
    name: "Escapement Vault",
    nodes: 2,
    tanks: 2,
    slippingCoils: 1,
    coilAmp: 0.21,
    coilFreq: 0.85,
    timeLimit: 80,
    startPressure: 0.58,
    mirrorStart: [1, 3, 2, 6],
    mirrorTargets: [7, 5, 0, 4],
  },
  4: {
    name: "Grand Horology Core",
    nodes: 2,
    tanks: 2,
    slippingCoils: 1,
    coilAmp: 0.25,
    coilFreq: 0.98,
    timeLimit: 75,
    startPressure: -0.62,
    mirrorStart: [4, 6, 3, 1],
    mirrorTargets: [7, 5, 0, 4],
  },
};

// Level completion celebration state (Phase 19)
let safeHoldTime = 0;
const SAFE_HOLD_REQUIRED = 1.2; // seconds both tanks must remain safely balanced
let successParticles = [];

function triggerLevelComplete() {
  if (gameState !== "playing") return;
  gameState = "complete";
  playSuccess();
  successParticles = [];
  for (let i = 0; i < 48; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 60 + Math.random() * 190;
    successParticles.push({
      x: WIDTH / 2,
      y: HEIGHT / 2 - 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      life: 1.0 + Math.random() * 1.1,
      maxLife: 2.1,
      size: 3 + Math.random() * 4.5,
      color: i % 2 === 0 ? "#7cf2b4" : "#f4dca0",
    });
  }
}

function advanceToNextLevel() {
  const next = currentLevel + 1;
  safeHoldTime = 0;
  successParticles = [];
  loadLevel(LEVELS[next] ? next : 1);
}

function loadLevel(levelNum) {
  const cfg = LEVELS[levelNum] || LEVELS[1];
  currentLevel = levelNum;
  remainingTime = cfg.timeLimit;
  gameState = "playing";
  blowoutTank = null;
  shakeTime = 0;
  blowoutParticles = [];
  safeHoldTime = 0;
  successParticles = [];

  manometer.pressure = cfg.startPressure;
  manometer.pressureVel = 0;
  manometer.targetPressure = cfg.startPressure;
  manometer.isBalanced = Math.abs(cfg.startPressure) <= 0.04;
  manometer.balanceGlow = manometer.isBalanced ? 1 : 0;

  for (let i = 0; i < mirrors.length; i++) {
    const startStep = cfg.mirrorStart[i] !== undefined ? cfg.mirrorStart[i] : 0;
    const targetStep = cfg.mirrorTargets[i] !== undefined ? cfg.mirrorTargets[i] : (i === 0 ? 7 : i === 1 ? 5 : i === 2 ? 0 : 4);
    mirrors[i].steps = startStep;
    mirrors[i].angle = startStep * (Math.PI / 4);
    mirrors[i].targetAngle = mirrors[i].angle;
    mirrors[i].targetStep = targetStep;
    mirrors[i].toggleOn = false;
    mirrors[i].flash = 0;
  }

  player.x = 480;
  player.y = 468;
  player.vx = 0;
  player.vy = 0;
  player.slowTimer = 0;
  player.hitCooldown = 0;

  // Reset moving mainspring coils cleanly (Phase 27)
  if (typeof mainspringHazards !== "undefined") {
    for (const h of mainspringHazards) {
      h.x = h.baseX;
      h.angle = 0;
    }
  }

  // Clear tick tracker & stuck input keys on restart (Phase 29)
  lastTickSec = -1;
  keys.left = false;
  keys.right = false;
  keys.up = false;
  keys.down = false;
  keys.q = false;
  keys.e = false;
}

// HUD state (Phase 16)
let currentLevel = 1;
const LEVEL_TIME_LIMIT = 120; // seconds
let remainingTime = LEVEL_TIME_LIMIT;

// Pressure safety limits & blowout failure state (Phase 11)
const WARN_PRESSURE = 0.65;
const MAX_PRESSURE = 0.96;
let gameState = "playing"; // "playing" | "failed"
let blowoutTank = null;    // "TANK A" | "TANK B" | null
let shakeTime = 0;
let blowoutParticles = [];

function triggerBlowout(tankLabel, ox, oy) {
  if (gameState === "failed") return;
  gameState = "failed";
  playBlowout();
  blowoutTank = tankLabel;
  shakeTime = 0.65;
  blowoutParticles = [];
  for (let i = 0; i < 42; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 45 + Math.random() * 190;
    blowoutParticles.push({
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 40,
      life: 0.7 + Math.random() * 0.9,
      maxLife: 1.6,
      size: 4 + Math.random() * 10,
      kind: i % 3 === 0 ? "spark" : "steam",
    });
  }
}

function resetGame() {
  loadLevel(currentLevel);
}

// Moving slipping mainspring coil hazards for Level 2 (Phase 22)
const mainspringHazards = [
  { baseX: 350, y: 318, x: 350, range: 115, speed: 1.35, radius: 22, angle: 0, rotSpeed: 4.2, phase: 0 },
  { baseX: 610, y: 262, x: 610, range: 105, speed: 1.6, radius: 20, angle: 0, rotSpeed: -4.8, phase: Math.PI },
];

// Interactive Mirror Panels & Functional Toggle Switches (Phase 13, 14, 15 & 24)
const ORIENTATIONS = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
const mirrors = [
  { id: "M1", x: 112, y: 286, w: 46, h: 10, angle: 0, targetAngle: 0, steps: 0, targetStep: 7, switchX: 112, switchY: 332, keyLabel: "1", toggleOn: false, flash: 0, valveNudge: -0.08, levelMin: 1 },
  { id: "M2", x: WIDTH - 112, y: 286, w: 46, h: 10, angle: 0, targetAngle: 0, steps: 0, targetStep: 5, switchX: WIDTH - 112, switchY: 332, keyLabel: "2", toggleOn: false, flash: 0, valveNudge: 0.08, levelMin: 1 },
  { id: "M3", x: 248, y: 196, w: 42, h: 10, angle: 0, targetAngle: 0, steps: 0, targetStep: 0, switchX: 248, switchY: 238, keyLabel: "3", toggleOn: false, flash: 0, valveNudge: -0.06, levelMin: 2 },
  { id: "M4", x: WIDTH - 248, y: 196, w: 42, h: 10, angle: 0, targetAngle: 0, steps: 0, targetStep: 4, switchX: WIDTH - 248, switchY: 238, keyLabel: "4", toggleOn: false, flash: 0, valveNudge: 0.06, levelMin: 2 },
];

function getActiveMirrors() {
  return mirrors.filter((m) => currentLevel >= m.levelMin);
}

function getLinkedMirrorCount() {
  let count = 0;
  for (const m of getActiveMirrors()) {
    if (m.steps === m.targetStep) count++;
  }
  return count;
}

function rotateMirror(index) {
  const m = mirrors[index];
  if (!m) return;
  m.steps = (m.steps + 1) % 8;
  m.targetAngle += Math.PI / 4; // Exact 45-degree step per switch activation
  m.toggleOn = !m.toggleOn;
  m.flash = 1;
  playGearClick();

  // Connected mechanical layout feedback: nudge linked valve pressure slightly
  // without overriding or breaking manual pressure controls (Phase 15)
  manometer.targetPressure = Math.max(-1.05, Math.min(1.05, manometer.targetPressure + m.valveNudge));
}

// Main Menu / Pause / How-to-Play button rects (all 4 levels playable)
const menuButtons = {
  start: { x: WIDTH / 2 - 120, y: 205, w: 240, h: 36, label: "▶ Start Game" },
  howto: { x: WIDTH / 2 - 120, y: 249, w: 240, h: 34, label: "? How to Play" },
  lvl1: { x: WIDTH / 2 - 154, y: 296, w: 72, h: 32, label: "Lvl 1" },
  lvl2: { x: WIDTH / 2 - 74, y: 296, w: 72, h: 32, label: "Lvl 2" },
  lvl3: { x: WIDTH / 2 + 6, y: 296, w: 72, h: 32, label: "Lvl 3" },
  lvl4: { x: WIDTH / 2 + 86, y: 296, w: 72, h: 32, label: "Lvl 4" },
};
const pauseButtons = {
  resume: { x: WIDTH / 2 - 110, y: 222, w: 220, h: 36, label: "▶ Resume [ESC]" },
  restart: { x: WIDTH / 2 - 110, y: 268, w: 220, h: 36, label: "↻ Restart [R]" },
  menu: { x: WIDTH / 2 - 110, y: 314, w: 220, h: 36, label: "⌂ Main Menu" },
};

function hitRect(mx, my, r) {
  return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
}

// Pointer cursor feedback on interactive canvas buttons
canvas.addEventListener("mousemove", (e) => {
  const { mx, my } = getCanvasCoords(e);
  let hovering = hitRect(mx, my, muteBtnRect);

  if (gameState === "menu") {
    hovering =
      hovering ||
      hitRect(mx, my, menuButtons.start) ||
      hitRect(mx, my, menuButtons.howto) ||
      hitRect(mx, my, menuButtons.lvl1) ||
      hitRect(mx, my, menuButtons.lvl2) ||
      hitRect(mx, my, menuButtons.lvl3) ||
      hitRect(mx, my, menuButtons.lvl4);
  } else if (gameState === "paused") {
    hovering =
      hovering ||
      hitRect(mx, my, pauseButtons.resume) ||
      hitRect(mx, my, pauseButtons.restart) ||
      hitRect(mx, my, pauseButtons.menu);
  }

  canvas.style.cursor = hovering ? "pointer" : "default";
});

// Click on the buttons or left/right side of the manometer to adjust pressure
canvas.addEventListener("click", (e) => {
  const { mx, my } = getCanvasCoords(e);

  // Mute / Unmute toggle button (Phase 28)
  if (hitRect(mx, my, muteBtnRect)) {
    toggleMute();
    return;
  }

  if (gameState === "menu") {
    if (hitRect(mx, my, menuButtons.start)) {
      loadLevel(1);
      playGearClick();
    } else if (hitRect(mx, my, menuButtons.howto)) {
      gameState = "howto";
      playGearClick();
    } else if (hitRect(mx, my, menuButtons.lvl1)) {
      loadLevel(1);
      playGearClick();
    } else if (hitRect(mx, my, menuButtons.lvl2)) {
      loadLevel(2);
      playGearClick();
    } else if (hitRect(mx, my, menuButtons.lvl3)) {
      loadLevel(3);
      playGearClick();
    } else if (hitRect(mx, my, menuButtons.lvl4)) {
      loadLevel(4);
      playGearClick();
    }
    return;
  }
  if (gameState === "howto") {
    gameState = "menu";
    return;
  }
  if (gameState === "paused") {
    if (hitRect(mx, my, pauseButtons.resume)) gameState = "playing";
    else if (hitRect(mx, my, pauseButtons.restart)) resetGame();
    else if (hitRect(mx, my, pauseButtons.menu)) gameState = "menu";
    return;
  }
  if (gameState === "failed") {
    resetGame();
    return;
  }
  if (gameState === "complete") {
    if (mx < WIDTH / 2 - 20) resetGame();
    else advanceToNextLevel();
    return;
  }

  // Check active mirror toggle switches (Phase 13 & Phase 24)
  for (let i = 0; i < mirrors.length; i++) {
    const m = mirrors[i];
    if (currentLevel < m.levelMin) continue;
    if (mx >= m.switchX - 36 && mx <= m.switchX + 36 && my >= m.switchY - 12 && my <= m.switchY + 12) {
      rotateMirror(i);
      return;
    }
    if (Math.hypot(mx - m.x, my - m.y) <= 28) {
      rotateMirror(i);
      return;
    }
  }

  for (const btn of pressureButtons) {
    if (mx >= btn.x && mx <= btn.x + btn.w && my >= btn.y && my <= btn.y + btn.h) {
      if (btn.id === "dec") {
        manometer.targetPressure = Math.max(-1.05, manometer.targetPressure - 0.25);
        playPressureAdjust(-1);
      } else if (btn.id === "inc") {
        manometer.targetPressure = Math.min(1.05, manometer.targetPressure + 0.25);
        playPressureAdjust(1);
      } else {
        manometer.targetPressure = 0;
        playGearClick();
      }
      return;
    }
  }

  if (mx >= manometer.cx - 120 && mx <= manometer.cx + 120 && my >= 36 && my <= 210) {
    if (mx < manometer.cx - 10) {
      manometer.targetPressure = Math.max(-1.05, manometer.targetPressure - 0.25);
    } else if (mx > manometer.cx + 10) {
      manometer.targetPressure = Math.min(1.05, manometer.targetPressure + 0.25);
    } else {
      // Clicking center resets pressure to equilibrium
      manometer.targetPressure = 0;
    }
  }
});

// Mouse wheel adjusts pressure smoothly
canvas.addEventListener("wheel", (e) => {
  if (gameState !== "playing") return;
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.1 : -0.1;
  manometer.targetPressure = Math.max(-1.05, Math.min(1.05, manometer.targetPressure + delta));
  playPressureAdjust(delta);
}, { passive: false });

// Small mechanical explorer character (Phase 03 & Phase 04)
const player = {
  x: 480,
  y: 468, // Starts on the top edge of the main lower platform
  width: 28,
  height: 44,
  vx: 0,
  vy: 0,
  speed: 190,
  accel: 1400,
  friction: 1200,
  facing: 1, // 1 = right, -1 = left
  state: "idle", // "idle" | "walk"
  walkCycle: 0,
  keyAngle: 0,
  slowTimer: 0,   // Temporary movement slowdown after touching a coil (Phase 23)
  hitCooldown: 0, // Brief invulnerability window for fair, predictable collisions
};

// Inner playable bounds (inside the brass frame border)
const GAME_BOUNDS = {
  minX: 48,
  maxX: WIDTH - 48,
  minY: 92,
  maxY: HEIGHT - 32,
};

// Pocketwatch interior gear layout (background and midground layers)
const gears = [
  // Deep background bronze gears
  { x: 140, y: 120, radius: 95, teeth: 18, speed: 0.14, angle: 0.1, style: "bronze", spokes: 6, hole: 22, alpha: 0.42 },
  { x: 825, y: 135, radius: 110, teeth: 20, speed: -0.11, angle: 0.4, style: "bronze", spokes: 5, hole: 26, alpha: 0.38 },
  { x: 480, y: 270, radius: 175, teeth: 32, speed: 0.06, angle: 0.0, style: "darkBrass", spokes: 8, hole: 58, alpha: 0.32 },

  // Interlocking golden gears (left cluster - solid obstacles)
  { x: 165, y: 375, radius: 68, teeth: 14, speed: 0.32, angle: 0.2, style: "gold", spokes: 5, hole: 16, alpha: 0.92, solid: true },
  { x: 262, y: 428, radius: 44, teeth: 10, speed: -0.45, angle: 0.05, style: "brass", spokes: 4, hole: 11, alpha: 0.9, solid: true },
  { x: 95, y: 280, radius: 42, teeth: 10, speed: -0.45, angle: 0.3, style: "copper", spokes: 4, hole: 10, alpha: 0.85, solid: true },

  // Interlocking golden gears (right cluster - solid obstacles)
  { x: 800, y: 370, radius: 74, teeth: 16, speed: -0.28, angle: 0.15, style: "gold", spokes: 6, hole: 18, alpha: 0.92, solid: true },
  { x: 702, y: 422, radius: 38, teeth: 9, speed: 0.5, angle: 0.0, style: "brass", spokes: 4, hole: 9, alpha: 0.9, solid: true },
  { x: 878, y: 275, radius: 46, teeth: 11, speed: 0.4, angle: 0.25, style: "copper", spokes: 5, hole: 11, alpha: 0.85, solid: true },

  // Upper escapement-style accents (solid obstacles)
  { x: 310, y: 115, radius: 34, teeth: 12, speed: -0.55, angle: 0.2, style: "gold", spokes: 4, hole: 8, alpha: 0.78, solid: true },
  { x: 650, y: 110, radius: 36, teeth: 12, speed: 0.52, angle: 0.1, style: "gold", spokes: 4, hole: 9, alpha: 0.78, solid: true },
];

// Metallic platforms inside the pocketwatch chamber
const platforms = [
  { x: 70, y: 468, w: 820, h: 32, rivets: 10, accent: "brass" },
  { x: 115, y: 356, w: 180, h: 20, rivets: 4, accent: "bronze" },
  { x: 665, y: 356, w: 180, h: 20, rivets: 4, accent: "bronze" },
  { x: 340, y: 404, w: 280, h: 22, rivets: 5, accent: "gold" },
  { x: 205, y: 220, w: 120, h: 16, rivets: 3, accent: "brass" },
  { x: 635, y: 220, w: 120, h: 16, rivets: 3, accent: "brass" },
];

const GEAR_PALETTES = {
  gold: { outer: "#e6c47a", mid: "#c79a44", inner: "#7c5a1e", stroke: "#4a330e", hub: "#f0d695" },
  brass: { outer: "#d2ad68", mid: "#a8823c", inner: "#63491b", stroke: "#3c2a0d", hub: "#e1c182" },
  bronze: { outer: "#b07c4f", mid: "#855832", inner: "#4e311a", stroke: "#2b190b", hub: "#c99567" },
  copper: { outer: "#c9855c", mid: "#995c37", inner: "#59321b", stroke: "#30190c", hub: "#dda07a" },
  darkBrass: { outer: "#7a6139", mid: "#564224", inner: "#2f2312", stroke: "#1c1409", hub: "#967a4c" },
};

// Reusable collision helpers (Phase 05)
function getPlayerBounds(p) {
  return {
    left: p.x - p.width / 2,
    right: p.x + p.width / 2,
    top: p.y - p.height,
    bottom: p.y,
  };
}

function resolveWallCollisions(p, bounds) {
  const halfW = p.width / 2;
  let collided = false;

  if (p.x - halfW < bounds.minX) {
    p.x = bounds.minX + halfW;
    p.vx = Math.max(0, p.vx);
    collided = true;
  } else if (p.x + halfW > bounds.maxX) {
    p.x = bounds.maxX - halfW;
    p.vx = Math.min(0, p.vx);
    collided = true;
  }

  if (p.y - p.height < bounds.minY - 44) {
    p.y = bounds.minY - 44 + p.height;
    p.vy = Math.max(0, p.vy);
    collided = true;
  } else if (p.y > bounds.maxY) {
    p.y = bounds.maxY;
    p.vy = Math.min(0, p.vy);
    collided = true;
  }

  return collided;
}

function resolveRectCollision(p, rect) {
  const box = getPlayerBounds(p);
  const overlapX = Math.min(box.right, rect.x + rect.w) - Math.max(box.left, rect.x);
  const overlapY = Math.min(box.bottom, rect.y + rect.h) - Math.max(box.top, rect.y);

  if (overlapX <= 0 || overlapY <= 0) {
    return false;
  }

  const pCenterX = p.x;
  const pCenterY = p.y - p.height / 2;
  const rCenterX = rect.x + rect.w / 2;
  const rCenterY = rect.y + rect.h / 2;

  if (overlapX < overlapY) {
    if (pCenterX < rCenterX) {
      p.x -= overlapX;
      p.vx = Math.min(0, p.vx);
    } else {
      p.x += overlapX;
      p.vx = Math.max(0, p.vx);
    }
  } else {
    if (pCenterY < rCenterY) {
      p.y -= overlapY;
      p.vy = Math.min(0, p.vy);
    } else {
      p.y += overlapY;
      p.vy = Math.max(0, p.vy);
    }
  }

  return true;
}

function resolveCircleCollision(p, cx, cy, radius) {
  const box = getPlayerBounds(p);
  const closestX = Math.max(box.left, Math.min(cx, box.right));
  const closestY = Math.max(box.top, Math.min(cy, box.bottom));

  let dx = closestX - cx;
  let dy = closestY - cy;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) {
    return false;
  }

  let dist = Math.sqrt(distSq);
  if (dist === 0) {
    // Fallback direction from circle center to player center
    dx = p.x - cx;
    dy = (p.y - p.height / 2) - cy;
    dist = Math.hypot(dx, dy) || 1;
  }

  const nx = dx / dist;
  const ny = dy / dist;
  const push = radius - dist;

  p.x += nx * push;
  p.y += ny * push;

  // Cancel velocity component directed into the solid gear
  const vn = p.vx * nx + p.vy * ny;
  if (vn < 0) {
    p.vx -= vn * nx;
    p.vy -= vn * ny;
  }

  return true;
}

function resolveAllCollisions(p) {
  // Run two short passes so corners between walls, platforms, and gears stay crisp
  for (let pass = 0; pass < 2; pass++) {
    resolveWallCollisions(p, GAME_BOUNDS);

    for (const platform of platforms) {
      resolveRectCollision(p, platform);
    }

    for (const gear of gears) {
      if (gear.solid) {
        resolveCircleCollision(p, gear.x, gear.y, gear.radius);
      }
    }
  }
}

function update(dt) {
  elapsed += dt;

  // Clamp dt to keep movement and animations smooth after tab switches
  const step = Math.min(dt, 0.05);

  if (shakeTime > 0) {
    shakeTime = Math.max(0, shakeTime - step);
  }

  // Moving slipping mainspring coil hazards (Level 2, Phase 22, 23 & 25)
  if (player.slowTimer > 0) player.slowTimer = Math.max(0, player.slowTimer - step);
  if (player.hitCooldown > 0) player.hitCooldown = Math.max(0, player.hitCooldown - step);

  if (currentLevel === 2) {
    for (const h of mainspringHazards) {
      h.x = h.baseX + Math.sin(elapsed * (h.speed * 1.15) + h.phase) * h.range;
      h.angle += h.rotSpeed * 1.15 * step;

      if (resolveCircleCollision(player, h.x, h.y, h.radius) && player.hitCooldown <= 0) {
        // Fair, predictable collision response: brief slowdown + clean pushback
        const pushDir = player.x >= h.x ? 1 : -1;
        player.vx = pushDir * 165;
        player.vy = -90;
        player.slowTimer = 1.6;
        player.hitCooldown = 0.65;
        shakeTime = Math.max(shakeTime, 0.2);
        manometer.pressureVel += pushDir * 0.32;
      }
    }
  }

  // Smoothly animate mirror panel rotations & switch flash (Phase 13 & Phase 14)
  for (const m of mirrors) {
    m.angle += (m.targetAngle - m.angle) * Math.min(1, step * 10);
    if (m.flash > 0) m.flash = Math.max(0, m.flash - step * 3.5);
  }

  // Update blowout steam/spark particles when a tank ruptures
  for (let i = blowoutParticles.length - 1; i >= 0; i--) {
    const pt = blowoutParticles[i];
    pt.x += pt.vx * step;
    pt.y += pt.vy * step;
    pt.vy += (pt.kind === "spark" ? 260 : -45) * step;
    pt.life -= step;
    if (pt.life <= 0) blowoutParticles.splice(i, 1);
  }

  // Update celebratory particles on level completion (Phase 19)
  for (let i = successParticles.length - 1; i >= 0; i--) {
    const pt = successParticles[i];
    pt.x += pt.vx * step;
    pt.y += pt.vy * step;
    pt.vy += 120 * step;
    pt.life -= step;
    if (pt.life <= 0) successParticles.splice(i, 1);
  }

  if (gameState === "failed" || gameState === "complete" || gameState === "menu" || gameState === "howto" || gameState === "paused") {
    return;
  }

  // Real-time level countdown timer with timeout failure (Phase 16 & Phase 25)
  if (remainingTime > 0) {
    remainingTime = Math.max(0, remainingTime - step);
    // Mechanical pocketwatch tick every second (Phase 28)
    const secNow = Math.ceil(remainingTime);
    if (secNow !== lastTickSec) {
      lastTickSec = secNow;
      playTick();
    }
    if (remainingTime === 0) {
      gameState = "failed";
      blowoutTank = "TIME EXPIRED";
      shakeTime = 0.45;
      playBlowout();
      return;
    }
  }

  // Interactive escapement-pallet manometer controls ([Q] / [E])
  if (keys.q) {
    manometer.targetPressure = Math.max(-1.05, manometer.targetPressure - 1.15 * step);
  }
  if (keys.e) {
    manometer.targetPressure = Math.min(1.05, manometer.targetPressure + 1.15 * step);
  }
  // Smooth spring-damped liquid physics inside both U-tube columns (Phase 07)
  const stiffness = 26;
  const damping = 5.4;
  const force = (manometer.targetPressure - manometer.pressure) * stiffness;
  manometer.pressureVel += (force - manometer.pressureVel * damping) * step;
  manometer.pressure += manometer.pressureVel * step;

  // Keep pressure within physical column limits
  if (manometer.pressure < -1.08) {
    manometer.pressure = -1.08;
    manometer.pressureVel *= -0.25;
  } else if (manometer.pressure > 1.08) {
    manometer.pressure = 1.08;
    manometer.pressureVel *= -0.25;
  }

  // Drive wave ripple and internal flow animation from liquid velocity
  const flowSpeed = Math.abs(manometer.pressureVel);
  manometer.wavePhase += step * (3.2 + flowSpeed * 9.0);
  manometer.flowOffset += manometer.pressureVel * step * 68;

  // Pressure equalization detection & subtle settle near equilibrium (Phase 09)
  const nearTarget = Math.abs(manometer.targetPressure) <= 0.06;
  if (!keys.q && !keys.e && nearTarget) {
    manometer.targetPressure *= Math.max(0, 1 - step * 3.5);
  }
  manometer.isBalanced =
    Math.abs(manometer.pressure) <= 0.04 && Math.abs(manometer.pressureVel) <= 0.14;
  const targetGlow = manometer.isBalanced ? 1 : 0;
  manometer.balanceGlow += (targetGlow - manometer.balanceGlow) * Math.min(1, step * 6);

  // Pressure limit check -> trigger visible blowout & game failure (Phase 11)
  if (Math.abs(manometer.pressure) >= MAX_PRESSURE) {
    if (manometer.pressure < 0) {
      triggerBlowout("TANK A", 152, 172);
    } else {
      triggerBlowout("TANK B", WIDTH - 152, 172);
    }
    return;
  }

  // Level 2 high-pressure finale: active slipping mainspring coil surge (Phase 20 & Phase 21)
  const levelCfg = LEVELS[currentLevel] || LEVELS[1];
  if (levelCfg.slippingCoils > 0) {
    // Combined primary + secondary harmonic surge for multi-section pressure balancing
    const primarySurge = Math.sin(elapsed * levelCfg.coilFreq) * levelCfg.coilAmp;
    const secondarySurge = Math.cos(elapsed * (levelCfg.coilFreq * 2.1)) * (levelCfg.coilAmp * 0.45);
    const surge = (primarySurge + secondarySurge) * step;
    manometer.targetPressure = Math.max(-1.05, Math.min(1.05, manometer.targetPressure + surge));
  }

  // Check level completion:
  // Level 1: both linked tanks held at safe balanced pressure (Phase 19)
  // Level 2: safe balanced pressure AND both mirror panels linked (Phase 20)
  const safeBalanced = manometer.isBalanced && Math.abs(manometer.pressure) < WARN_PRESSURE;
  const totalMirrors = getActiveMirrors().length;
  const mirrorsReady = currentLevel < 2 || getLinkedMirrorCount() === totalMirrors;
  if (safeBalanced && mirrorsReady) {
    safeHoldTime += step;
    if (safeHoldTime >= SAFE_HOLD_REQUIRED) {
      triggerLevelComplete();
      return;
    }
  } else {
    safeHoldTime = Math.max(0, safeHoldTime - step * 1.5);
  }

  // Escapement-pallet mechanical transfer animation (Phase 12)
  if (Math.abs(manometer.pressureVel) > 0.04) {
    manometer.transferDir = manometer.pressureVel > 0 ? 1 : -1;
  } else if (Math.abs(manometer.targetPressure - manometer.pressure) > 0.04) {
    manometer.transferDir = manometer.targetPressure > manometer.pressure ? 1 : -1;
  } else {
    manometer.transferDir = 0;
  }
  const wheelSpeed = manometer.transferDir * (1.2 + Math.abs(manometer.pressureVel) * 4.5);
  manometer.escapeWheelAngle += wheelSpeed * step;

  const idleTick = Math.sin(elapsed * 2.4) * 0.035;
  manometer.palletAngle = manometer.pressure * 0.36 + idleTick;

  // Compute desired direction vector from WASD / arrow keys
  let dirX = 0;
  let dirY = 0;
  if (keys.left) dirX -= 1;
  if (keys.right) dirX += 1;
  if (keys.up) dirY -= 1;
  if (keys.down) dirY += 1;

  // Normalize diagonal input so diagonal speed matches cardinal speed
  const mag = Math.hypot(dirX, dirY);
  if (mag > 0) {
    dirX /= mag;
    dirY /= mag;
  }

  // Smooth acceleration toward target velocity (slowed temporarily after coil touch, Phase 23)
  const effectiveSpeed = player.slowTimer > 0 ? player.speed * 0.42 : player.speed;
  const targetVx = dirX * effectiveSpeed;
  const targetVy = dirY * effectiveSpeed;
  const rate = mag > 0 ? player.accel : player.friction;
  const maxDelta = rate * step;

  const dvx = targetVx - player.vx;
  const dvy = targetVy - player.vy;
  const dvMag = Math.hypot(dvx, dvy);
  if (dvMag <= maxDelta) {
    player.vx = targetVx;
    player.vy = targetVy;
  } else if (dvMag > 0) {
    player.vx += (dvx / dvMag) * maxDelta;
    player.vy += (dvy / dvMag) * maxDelta;
  }

  // Apply velocity
  player.x += player.vx * step;
  player.y += player.vy * step;

  // Resolve collisions against walls, metallic platforms, and solid gears
  resolveAllCollisions(player);

  // Update facing direction and walking/idle animation state
  const currentSpeed = Math.hypot(player.vx, player.vy);
  if (Math.abs(player.vx) > 5) {
    player.facing = player.vx > 0 ? 1 : -1;
  }

  if (currentSpeed > 12) {
    player.state = "walk";
    const speedRatio = Math.min(1.2, currentSpeed / player.speed);
    player.walkCycle += step * 11 * speedRatio;
    player.keyAngle += step * (2.5 + 4.5 * speedRatio);
  } else {
    player.state = "idle";
    player.keyAngle += step * 1.4;
  }
}

function drawBackground() {
  // Deep radial mechanical gradient
  const bg = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 40, WIDTH / 2, HEIGHT / 2, 620);
  bg.addColorStop(0, "#27231e");
  bg.addColorStop(0.55, "#191b20");
  bg.addColorStop(1, "#0e1014");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Faint machined concentric rings (pocketwatch inner caseback)
  ctx.save();
  ctx.translate(WIDTH / 2, HEIGHT / 2);

  for (let r = 90; r <= 420; r += 55) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 110 === 0 ? "rgba(198, 158, 88, 0.14)" : "rgba(160, 128, 76, 0.07)";
    ctx.lineWidth = r % 110 === 0 ? 1.5 : 1;
    ctx.stroke();
  }

  // Dial tick marks around outer watch ring
  const outerRing = 250;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const isMajor = i % 5 === 0;
    const len = isMajor ? 14 : 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (outerRing - len), Math.sin(a) * (outerRing - len));
    ctx.lineTo(Math.cos(a) * outerRing, Math.sin(a) * outerRing);
    ctx.strokeStyle = isMajor ? "rgba(217, 183, 120, 0.28)" : "rgba(180, 148, 96, 0.14)";
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.stroke();
  }

  // Subtle decorative mainspring coil in the lower center background
  ctx.beginPath();
  for (let t = 0; t < 38; t += 0.15) {
    const r = 10 + t * 1.45;
    const x = Math.cos(t + elapsed * 0.08) * r;
    const y = Math.sin(t + elapsed * 0.08) * r;
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(176, 124, 79, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawGear(g) {
  const palette = GEAR_PALETTES[g.style] || GEAR_PALETTES.brass;
  const angle = g.angle + elapsed * g.speed;
  const innerR = g.radius * 0.84;
  const toothDepth = g.radius * 0.14;
  const step = (Math.PI * 2) / g.teeth;

  ctx.save();
  ctx.globalAlpha = g.alpha;
  ctx.translate(g.x, g.y);
  ctx.rotate(angle);

  // Drop shadow for depth
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 4;

  // Gear tooth silhouette
  ctx.beginPath();
  for (let i = 0; i < g.teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.36;
    const a3 = a0 + step * 0.64;
    const a4 = a0 + step * 0.78;
    const rOut = g.radius + toothDepth;

    if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    ctx.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
    ctx.lineTo(Math.cos(a2) * rOut, Math.sin(a2) * rOut);
    ctx.lineTo(Math.cos(a3) * rOut, Math.sin(a3) * rOut);
    ctx.lineTo(Math.cos(a4) * innerR, Math.sin(a4) * innerR);
  }
  ctx.closePath();

  const grad = ctx.createRadialGradient(-g.radius * 0.25, -g.radius * 0.25, g.hole * 0.4, 0, 0, g.radius + toothDepth);
  grad.addColorStop(0, palette.outer);
  grad.addColorStop(0.55, palette.mid);
  grad.addColorStop(1, palette.inner);

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.stroke;
  ctx.stroke();

  // Inner recessed ring
  const rimR = g.radius * 0.68;
  ctx.beginPath();
  ctx.arc(0, 0, rimR, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(18, 16, 14, 0.72)";
  ctx.fill();
  ctx.strokeStyle = palette.outer;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Spokes
  ctx.strokeStyle = palette.mid;
  ctx.lineWidth = Math.max(4, g.radius * 0.11);
  for (let i = 0; i < g.spokes; i++) {
    const sa = (i / g.spokes) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(sa) * g.hole, Math.sin(sa) * g.hole);
    ctx.lineTo(Math.cos(sa) * (rimR + 2), Math.sin(sa) * (rimR + 2));
    ctx.stroke();
  }

  // Center hub
  ctx.beginPath();
  ctx.arc(0, 0, g.hole * 1.15, 0, Math.PI * 2);
  ctx.fillStyle = palette.hub;
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Jewel bearing pin
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(3.5, g.hole * 0.36), 0, Math.PI * 2);
  ctx.fillStyle = g.style === "gold" ? "#8f2d45" : "#2c241b";
  ctx.fill();
  ctx.strokeStyle = "#f2d89b";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

function drawClockworkParts() {
  // Subtle diagonal brass support struts linking upper & lower frames
  ctx.save();
  ctx.strokeStyle = "rgba(166, 128, 66, 0.32)";
  ctx.lineWidth = 4;

  ctx.beginPath();
  ctx.moveTo(24, 96);
  ctx.lineTo(130, 24);
  ctx.moveTo(WIDTH - 24, 96);
  ctx.lineTo(WIDTH - 130, 24);
  ctx.moveTo(24, HEIGHT - 96);
  ctx.lineTo(130, HEIGHT - 24);
  ctx.moveTo(WIDTH - 24, HEIGHT - 96);
  ctx.lineTo(WIDTH - 130, HEIGHT - 24);
  ctx.stroke();

  // Curved balance bridges on left and right
  ctx.strokeStyle = "rgba(196, 154, 84, 0.38)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(70, 468);
  ctx.quadraticCurveTo(85, 390, 145, 366);
  ctx.moveTo(WIDTH - 70, 468);
  ctx.quadraticCurveTo(WIDTH - 85, 390, WIDTH - 145, 366);
  ctx.stroke();

  // Vertical brass tension rods connecting lower platforms
  ctx.strokeStyle = "rgba(138, 108, 62, 0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(155, 376);
  ctx.lineTo(155, 468);
  ctx.moveTo(805, 376);
  ctx.lineTo(805, 468);
  ctx.moveTo(375, 426);
  ctx.lineTo(375, 468);
  ctx.moveTo(585, 426);
  ctx.lineTo(585, 468);
  ctx.stroke();

  ctx.restore();
}

function drawPlatform(p) {
  ctx.save();

  // Shadow beneath platform
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(p.x + 3, p.y + 5, p.w, p.h);

  // Metallic plate gradient
  const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
  grad.addColorStop(0, "#4a4e57");
  grad.addColorStop(0.28, "#2e3239");
  grad.addColorStop(0.8, "#1f2228");
  grad.addColorStop(1, "#14161a");

  ctx.fillStyle = grad;
  ctx.fillRect(p.x, p.y, p.w, p.h);

  // Brass/bronze top trim strip
  const trimColor = p.accent === "gold" ? "#e0bc6c" : p.accent === "brass" ? "#c89d54" : "#a87446";
  ctx.fillStyle = trimColor;
  ctx.fillRect(p.x, p.y, p.w, 4);

  // Outer bevel border
  ctx.strokeStyle = "rgba(217, 183, 120, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);

  // Rivets
  const spacing = p.w / (p.rivets + 1);
  for (let i = 1; i <= p.rivets; i++) {
    const rx = p.x + spacing * i;
    const ry = p.y + p.h * 0.58;
    ctx.beginPath();
    ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = trimColor;
    ctx.fill();
    ctx.strokeStyle = "#1a140d";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  ctx.restore();
}

function drawFrameAndCorners() {
  // Inner brass frame border (preserved from Phase 01)
  ctx.strokeStyle = "rgba(196, 160, 96, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, WIDTH - 48, HEIGHT - 48);

  // Subtle second hairline
  ctx.strokeStyle = "rgba(196, 160, 96, 0.22)";
  ctx.lineWidth = 1;
  ctx.strokeRect(32, 32, WIDTH - 64, HEIGHT - 64);

  // Corner brass bolts
  const corners = [
    [36, 36],
    [WIDTH - 36, 36],
    [36, HEIGHT - 36],
    [WIDTH - 36, HEIGHT - 36],
  ];
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#c89d54";
    ctx.fill();
    ctx.strokeStyle = "#3a2810";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 3.5, cy);
    ctx.lineTo(cx + 3.5, cy);
    ctx.strokeStyle = "#3a2810";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawTitle() {
  // Soft dark plaque behind title so it stays crisp over rotating clockwork
  ctx.save();
  ctx.fillStyle = "rgba(16, 18, 22, 0.72)";
  ctx.strokeStyle = "rgba(217, 183, 120, 0.5)";
  ctx.lineWidth = 1.5;
  const boxW = 540;
  const boxH = 116;
  const boxX = (WIDTH - boxW) / 2;
  const boxY = HEIGHT / 2 - boxH / 2;
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  // Game title (preserved from Phase 01)
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#d9b778";
  ctx.font = "bold 46px Georgia, serif";
  ctx.fillText("Horology Manometer", WIDTH / 2, HEIGHT / 2 - 22);

  ctx.fillStyle = "#a8b3c2";
  ctx.font = "600 26px Georgia, serif";
  ctx.fillText("G1412", WIDTH / 2, HEIGHT / 2 + 28);
  ctx.restore();
}

function drawCharacter() {
  const isWalking = player.state === "walk";
  const bob = isWalking
    ? Math.abs(Math.sin(player.walkCycle)) * -3.5
    : Math.sin(elapsed * 3.2) * 1.6;
  const legSwing = isWalking ? Math.sin(player.walkCycle) * 7 : 0;
  const armSwing = isWalking ? -Math.sin(player.walkCycle) * 6 : Math.sin(elapsed * 3.2) * 1.2;
  const eyePulse = 0.78 + Math.sin(elapsed * 5.0) * 0.22;

  ctx.save();
  ctx.translate(player.x, player.y);

  // Soft contact shadow on the metallic platform
  ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
  ctx.beginPath();
  ctx.ellipse(0, 2, isWalking ? 13 : 14, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle rim aura so the small character stays crisp against dark clockwork
  const aura = ctx.createRadialGradient(0, -24 + bob, 4, 0, -24 + bob, 32);
  aura.addColorStop(0, "rgba(116, 224, 240, 0.16)");
  aura.addColorStop(1, "rgba(116, 224, 240, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -24 + bob, 32, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(player.facing, 1);

  // Wind-up brass key on the back
  ctx.save();
  ctx.translate(-12, -22 + bob);
  const keyScaleY = Math.cos(player.keyAngle);
  ctx.strokeStyle = "#f2d68d";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-8, 0);
  ctx.stroke();

  ctx.scale(1, Math.max(0.25, Math.abs(keyScaleY)));
  ctx.beginPath();
  ctx.arc(-11, -4, 3.6, 0, Math.PI * 2);
  ctx.arc(-11, 4, 3.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Back leg
  ctx.save();
  ctx.translate(-4, -13 + bob * 0.4);
  ctx.rotate(-legSwing * 0.09);
  ctx.fillStyle = "#8a6835";
  ctx.fillRect(-3, 0, 6, 11);
  ctx.fillStyle = "#d9b778";
  ctx.fillRect(-3.5, 9, 8.5, 4);
  ctx.strokeStyle = "#2b1d0c";
  ctx.lineWidth = 1;
  ctx.strokeRect(-3, 0, 6, 11);
  ctx.restore();

  // Front leg
  ctx.save();
  ctx.translate(4, -13 + bob * 0.4);
  ctx.rotate(legSwing * 0.09);
  ctx.fillStyle = "#c89d54";
  ctx.fillRect(-3, 0, 6, 11);
  ctx.fillStyle = "#f0d494";
  ctx.fillRect(-3, 9, 9, 4);
  ctx.strokeStyle = "#2b1d0c";
  ctx.lineWidth = 1;
  ctx.strokeRect(-3, 0, 6, 11);
  ctx.restore();

  // Torso (riveted brass & steel chassis)
  const torsoGrad = ctx.createLinearGradient(-11, -30 + bob, 11, -12 + bob);
  torsoGrad.addColorStop(0, "#f2d89b");
  torsoGrad.addColorStop(0.5, "#c89d54");
  torsoGrad.addColorStop(1, "#7d5b24");
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = "#261a0a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-11, -30 + bob, 22, 18, 4);
  ctx.fill();
  ctx.stroke();

  // Miniature chest manometer gauge
  ctx.fillStyle = "#f4efe2";
  ctx.beginPath();
  ctx.arc(2, -21 + bob, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3a2810";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Gauge needle (sweeps slightly faster when walking)
  const needleAngle = -0.8 + Math.sin(elapsed * (isWalking ? 9 : 2.5)) * 0.9;
  ctx.strokeStyle = "#b5332a";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2, -21 + bob);
  ctx.lineTo(2 + Math.cos(needleAngle) * 3.8, -21 + bob + Math.sin(needleAngle) * 3.8);
  ctx.stroke();

  // Brass dome head
  const headGrad = ctx.createRadialGradient(-3, -41 + bob, 2, 0, -37 + bob, 14);
  headGrad.addColorStop(0, "#fff0c4");
  headGrad.addColorStop(0.45, "#e0bc6c");
  headGrad.addColorStop(1, "#8d682a");
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = "#261a0a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -37 + bob, 11.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing cyan manometer eye visor (high contrast against dark brass)
  ctx.fillStyle = "#16262e";
  ctx.beginPath();
  ctx.arc(5, -37 + bob, 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#f5dfab";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = `rgba(92, 232, 255, ${eyePulse})`;
  ctx.beginPath();
  ctx.arc(5.6, -37 + bob, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Eye glint
  ctx.fillStyle = "#e8fdff";
  ctx.beginPath();
  ctx.arc(6.5, -38.1 + bob, 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Top helmet antenna/finial
  ctx.strokeStyle = "#f2d68d";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -48.5 + bob);
  ctx.lineTo(0, -53 + bob);
  ctx.stroke();
  ctx.fillStyle = "#7be8ff";
  ctx.beginPath();
  ctx.arc(0, -54 + bob, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Articulated front arm
  ctx.save();
  ctx.translate(-1, -26 + bob);
  ctx.rotate(armSwing * 0.08);
  ctx.fillStyle = "#d9b778";
  ctx.strokeStyle = "#2b1d0c";
  ctx.lineWidth = 1.2;
  ctx.fillRect(-2.5, 0, 5, 11);
  ctx.strokeRect(-2.5, 0, 5, 11);
  // Hand claw
  ctx.fillStyle = "#f5dfab";
  ctx.beginPath();
  ctx.arc(0, 12, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // Visual indicator when temporarily slowed by a mainspring coil (Phase 23)
  if (player.slowTimer > 0) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ff9955";
    ctx.font = "bold 10px monospace";
    ctx.fillText("SLOWED", player.x, player.y - 62);
    ctx.restore();
  }
}

function drawManometer() {
  const { cx, topY, colOffset, tubeW, tubeH, pressure, palletAngle } = manometer;
  const leftX = cx - colOffset;
  const rightX = cx + colOffset;
  const bottomY = topY + tubeH;

  // Connected fluid levels (total volume stays constant)
  const leftFill = Math.max(0.12, Math.min(0.88, 0.5 - pressure * 0.36));
  const rightFill = Math.max(0.12, Math.min(0.88, 0.5 + pressure * 0.36));

  const leftKpa = Math.round(50 - pressure * 40);
  const rightKpa = Math.round(50 + pressure * 40);

  ctx.save();

  // Subtle brass backing plate (glows emerald-gold when balanced)
  const gAlpha = manometer.balanceGlow;
  ctx.fillStyle = "rgba(18, 20, 24, 0.76)";
  ctx.strokeStyle = gAlpha > 0.15
    ? `rgba(110, 232, 168, ${0.45 + gAlpha * 0.45})`
    : "rgba(217, 183, 120, 0.48)";
  ctx.lineWidth = gAlpha > 0.15 ? 2.2 : 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 126, topY - 40, 252, tubeH + 88, 8);
  ctx.fill();
  if (gAlpha > 0.1) {
    ctx.shadowColor = `rgba(92, 232, 162, ${gAlpha * 0.55})`;
    ctx.shadowBlur = 16;
  }
  ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;

  // Bottom U-tube connecting manifold (brass + glass fluid channel)
  ctx.strokeStyle = "#b88d44";
  ctx.lineWidth = tubeW + 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(leftX, bottomY - 4);
  ctx.lineTo(leftX, bottomY + 4);
  ctx.quadraticCurveTo(cx, bottomY + 24, rightX, bottomY + 4);
  ctx.lineTo(rightX, bottomY - 4);
  ctx.stroke();

  // Inner dark glass channel
  ctx.strokeStyle = "#0e151a";
  ctx.lineWidth = tubeW - 2;
  ctx.stroke();

  // Liquid flowing through the bottom U-curve
  ctx.strokeStyle = "#3ec8e6";
  ctx.lineWidth = tubeW - 6;
  ctx.stroke();

  // Helper to draw one glass U-tube column
  const drawColumn = (x, fill, label, kpa, isRight) => {
    const halfW = tubeW / 2;
    const liquidH = tubeH * fill;
    const liquidTop = bottomY - liquidH;
    const sloshAmp = Math.min(5.5, 0.9 + Math.abs(manometer.pressureVel) * 4.2);
    const phaseShift = isRight ? Math.PI : 0;

    // Glass tube interior
    ctx.fillStyle = "rgba(10, 16, 20, 0.9)";
    ctx.beginPath();
    ctx.roundRect(x - halfW, topY, tubeW, tubeH + 2, 5);
    ctx.fill();

    // Glowing manometer liquid with animated curved wave meniscus
    const liqGrad = ctx.createLinearGradient(x - halfW, liquidTop, x + halfW, liquidTop);
    liqGrad.addColorStop(0, "#1d7e9e");
    liqGrad.addColorStop(0.42, "#5ee6ff");
    liqGrad.addColorStop(1, "#18627d");
    ctx.fillStyle = liqGrad;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x - halfW + 3, topY + 2, tubeW - 6, tubeH, 3);
    ctx.clip();

    const waveLeft = Math.sin(manometer.wavePhase + phaseShift) * sloshAmp;
    const waveMid = Math.cos(manometer.wavePhase + phaseShift) * (sloshAmp * 0.65);
    const waveRight = Math.sin(manometer.wavePhase + phaseShift + Math.PI) * sloshAmp;

    ctx.beginPath();
    ctx.moveTo(x - halfW + 3, bottomY + 4);
    ctx.lineTo(x - halfW + 3, liquidTop + waveLeft);
    ctx.quadraticCurveTo(x, liquidTop + waveMid, x + halfW - 3, liquidTop + waveRight);
    ctx.lineTo(x + halfW - 3, bottomY + 4);
    ctx.closePath();
    ctx.fill();

    // Animated micro-bubbles inside the moving liquid column
    const dir = isRight ? 1 : -1;
    for (let b = 0; b < 3; b++) {
      const bx = x - 5 + b * 5;
      const rawOffset = (manometer.flowOffset * dir + b * 29 + elapsed * 14) % Math.max(16, liquidH);
      const by = bottomY - ((rawOffset + Math.max(16, liquidH)) % Math.max(16, liquidH));
      if (by > liquidTop + 6 && by < bottomY - 2) {
        ctx.fillStyle = "rgba(220, 251, 255, 0.42)";
        ctx.beginPath();
        ctx.arc(bx, by, 1.5 + (b % 2) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Bright meniscus crest line
    ctx.strokeStyle = "#dcfbff";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x - halfW + 3, liquidTop + waveLeft);
    ctx.quadraticCurveTo(x, liquidTop + waveMid, x + halfW - 3, liquidTop + waveRight);
    ctx.stroke();

    ctx.restore();

    // Subtle glass reflection highlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fillRect(x - halfW + 4, topY + 4, 4, tubeH - 8);

    // Brass tube outline
    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - halfW, topY, tubeW, tubeH + 2, 5);
    ctx.stroke();

    // Brass top cap
    ctx.fillStyle = "#c89d54";
    ctx.strokeStyle = "#3a2810";
    ctx.lineWidth = 1.2;
    ctx.fillRect(x - halfW - 3, topY - 6, tubeW + 6, 7);
    ctx.strokeRect(x - halfW - 3, topY - 6, tubeW + 6, 7);

    // Graduation tick marks
    const tickDir = x < cx ? -1 : 1;
    for (let i = 1; i <= 4; i++) {
      const ty = topY + (tubeH / 5) * i;
      ctx.beginPath();
      ctx.moveTo(x + tickDir * (halfW + 3), ty);
      ctx.lineTo(x + tickDir * (halfW + 10), ty);
      ctx.strokeStyle = i === 2 || i === 3 ? "rgba(217, 183, 120, 0.85)" : "rgba(217, 183, 120, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Pressure indicator & liquid height readouts
    const heightMm = Math.round(fill * 100);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#d9b778";
    ctx.font = "bold 11px Georgia, serif";
    ctx.fillText(label, x + tickDir * 39, topY + 22);

    ctx.fillStyle = "#7be8ff";
    ctx.font = "bold 12px monospace";
    ctx.fillText(`${kpa} kPa`, x + tickDir * 39, topY + 40);

    ctx.fillStyle = "#b8d9e3";
    ctx.font = "11px monospace";
    ctx.fillText(`${heightMm} mm`, x + tickDir * 39, topY + 57);
  };

  drawColumn(leftX, leftFill, "LEFT", leftKpa, false);
  drawColumn(rightX, rightFill, "RIGHT", rightKpa, true);

  // Animated escapement wheel behind the pallet fork pivot (Phase 12)
  ctx.save();
  ctx.translate(cx, topY - 12);
  ctx.rotate(manometer.escapeWheelAngle);
  const escR = 19;
  const escTeeth = 12;
  ctx.fillStyle = "#b88d44";
  ctx.strokeStyle = "#2b1d0c";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < escTeeth; i++) {
    const a0 = (i / escTeeth) * Math.PI * 2;
    const a1 = a0 + 0.16;
    const a2 = a0 + 0.3;
    if (i === 0) ctx.moveTo(Math.cos(a0) * (escR - 5), Math.sin(a0) * (escR - 5));
    ctx.lineTo(Math.cos(a1) * escR, Math.sin(a1) * escR);
    ctx.lineTo(Math.cos(a2) * (escR - 5), Math.sin(a2) * (escR - 5));
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(18, 20, 24, 0.85)";
  ctx.beginPath();
  ctx.arc(0, 0, escR - 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Escapement pallet fork pivoted between the top of the two columns
  ctx.save();
  ctx.translate(cx, topY - 12);
  ctx.rotate(palletAngle);

  // Crossbar arm
  ctx.strokeStyle = "#e0bc6c";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-colOffset + 6, 0);
  ctx.lineTo(colOffset - 6, 0);
  ctx.stroke();

  // Left & right downward pallet jewels/prongs
  ctx.strokeStyle = "#c89d54";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-colOffset + 6, 0);
  ctx.lineTo(-colOffset + 2, 11);
  ctx.moveTo(colOffset - 6, 0);
  ctx.lineTo(colOffset - 2, 11);
  ctx.stroke();

  // Ruby pallet jewels
  ctx.fillStyle = "#a82d4a";
  ctx.beginPath();
  ctx.arc(-colOffset + 2, 12, 3.2, 0, Math.PI * 2);
  ctx.arc(colOffset - 2, 12, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Pivot pin
  ctx.fillStyle = "#f4dca0";
  ctx.strokeStyle = "#3a2810";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();

  // Live tank-to-tank transfer indicator via the escapement pallet (Phase 12)
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 10.5px monospace";
  if (manometer.transferDir === 1) {
    ctx.fillStyle = "#7be8ff";
    ctx.fillText("A ▶▶ B", cx, topY + 24);
  } else if (manometer.transferDir === -1) {
    ctx.fillStyle = "#7be8ff";
    ctx.fillText("A ◀◀ B", cx, topY + 24);
  } else {
    ctx.fillStyle = "rgba(217, 183, 120, 0.58)";
    ctx.fillText("LOCKED", cx, topY + 24);
  }
  ctx.restore();

  // On-screen clickable brass pressure buttons (− / 0 / +)
  for (const btn of pressureButtons) {
    ctx.fillStyle = "rgba(44, 34, 20, 0.92)";
    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(btn.x, btn.y, btn.w, btn.h, 4);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4dca0";
    ctx.font = "bold 13px monospace";
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 0.5);
  }

  // Balanced status badge above the pallet fork (Phase 09)
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (manometer.isBalanced) {
    ctx.fillStyle = "#7cf2b4";
    ctx.font = "bold 11px Georgia, serif";
    ctx.fillText("● BALANCED", cx, topY - 28);
  } else {
    ctx.fillStyle = "rgba(240, 196, 108, 0.85)";
    ctx.font = "bold 10.5px Georgia, serif";
    ctx.fillText("○ UNBALANCED", cx, topY - 28);
  }
  ctx.restore();

  // Differential pressure & control hint
  const linkedCount = getLinkedMirrorCount();
  const totalMirrors = getActiveMirrors().length;
  const deltaP = rightKpa - leftKpa;
  const deltaSign = deltaP > 0 ? "+" : "";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = linkedCount === totalMirrors ? "#7cf2b4" : "rgba(217, 183, 120, 0.72)";
  ctx.font = "bold 9.5px monospace";
  ctx.fillText(`MIRROR LINK: ${linkedCount}/${totalMirrors}`, cx, topY + 42);

  ctx.fillStyle = manometer.isBalanced ? "#7cf2b4" : "rgba(123, 232, 255, 0.88)";
  ctx.font = "bold 11px monospace";
  ctx.fillText(`ΔP: ${deltaSign}${deltaP} kPa`, cx, bottomY + 12);

  ctx.fillStyle = "rgba(217, 183, 120, 0.72)";
  ctx.font = "10.5px Georgia, serif";
  ctx.fillText("[Q]/[−]  [R] Reset  [E]/[+]  •  Scroll", cx, bottomY + 50 - 9);

  ctx.restore();
}

function drawPressureTanks() {
  const { cx, topY, pressure, pressureVel } = manometer;
  const leftFill = Math.max(0.12, Math.min(0.88, 0.5 - pressure * 0.36));
  const rightFill = Math.max(0.12, Math.min(0.88, 0.5 + pressure * 0.36));
  const leftKpa = Math.round(50 - pressure * 40);
  const rightKpa = Math.round(50 + pressure * 40);

  const tanks = [
    {
      label: "TANK A",
      x: 118,
      y: 124,
      w: 68,
      h: 96,
      fill: leftFill,
      kpa: leftKpa,
      pipeStartX: 186,
      pipeEndX: cx - 126,
      dir: 1,
    },
    {
      label: "TANK B",
      x: WIDTH - 186,
      y: 124,
      w: 68,
      h: 96,
      fill: rightFill,
      kpa: rightKpa,
      pipeStartX: WIDTH - 186,
      pipeEndX: cx + 126,
      dir: -1,
    },
  ];

  const pipeY = topY + 26;

  for (const t of tanks) {
    // Connecting brass pipe between tank and manometer
    ctx.save();
    ctx.strokeStyle = "#3a2810";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(t.pipeStartX, t.y + 34);
    ctx.lineTo(t.pipeStartX + t.dir * 38, t.y + 34);
    ctx.lineTo(t.pipeStartX + t.dir * 38, pipeY);
    ctx.lineTo(t.pipeEndX, pipeY);
    ctx.stroke();

    // Inner brass pipe shine
    ctx.strokeStyle = "#b88d44";
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = "#f0d494";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Pipe flange collars at tank and manometer ends
    ctx.fillStyle = "#d9b778";
    ctx.strokeStyle = "#2b1d0c";
    ctx.lineWidth = 1.2;
    ctx.fillRect(t.pipeStartX - 3, t.y + 24, 6, 20);
    ctx.strokeRect(t.pipeStartX - 3, t.y + 24, 6, 20);
    ctx.fillRect(t.pipeEndX - 3, pipeY - 10, 6, 20);
    ctx.strokeRect(t.pipeEndX - 3, pipeY - 10, 6, 20);

    // Animated pressure pulse travelling along the pipe when liquid flows
    if (Math.abs(pressureVel) > 0.03) {
      const pulseT = ((elapsed * 1.8) % 1 + 1) % 1;
      const px = t.pipeStartX + (t.pipeEndX - t.pipeStartX) * (pressureVel > 0 ? pulseT : 1 - pulseT);
      ctx.fillStyle = "rgba(123, 232, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(px, Math.abs(px - t.pipeStartX) < 38 ? t.y + 34 : pipeY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Tank body shadow
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.roundRect(t.x + 4, t.y + 6, t.w, t.h, 14);
    ctx.fill();

    // Metallic brass/bronze tank cylinder (pulses red warning when near safe limit)
    const isDanger = Math.abs(pressure) >= WARN_PRESSURE &&
      ((t.label === "TANK A" && pressure < 0) || (t.label === "TANK B" && pressure > 0));
    const isRuptured = gameState === "failed" && blowoutTank === t.label;
    const warnPulse = 0.5 + 0.5 * Math.sin(elapsed * 12);

    const tankGrad = ctx.createLinearGradient(t.x, t.y, t.x + t.w, t.y);
    tankGrad.addColorStop(0, "#6e5122");
    tankGrad.addColorStop(0.28, "#d9b778");
    tankGrad.addColorStop(0.55, "#b5893e");
    tankGrad.addColorStop(1, "#4f3816");
    ctx.fillStyle = tankGrad;
    ctx.strokeStyle = isRuptured
      ? "#ff3b3b"
      : isDanger
        ? `rgba(255, 92, 66, ${0.65 + warnPulse * 0.35})`
        : "#2b1d0c";
    ctx.lineWidth = isDanger || isRuptured ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(t.x, t.y, t.w, t.h, 14);
    ctx.fill();
    if (isDanger || isRuptured) {
      ctx.shadowColor = isRuptured ? "#ff2a2a" : "rgba(255, 82, 56, 0.75)";
      ctx.shadowBlur = 14;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";

    if (isDanger && !isRuptured) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = `rgba(255, 110, 80, ${0.7 + warnPulse * 0.3})`;
      ctx.font = "bold 11px Georgia, serif";
      ctx.fillText("⚠ DANGER", t.x + t.w / 2, t.y - 20);
    }

    // Horizontal brass clamping bands
    ctx.fillStyle = "#8a6835";
    ctx.fillRect(t.x + 1, t.y + 18, t.w - 2, 5);
    ctx.fillRect(t.x + 1, t.y + t.h - 23, t.w - 2, 5);

    // Top pressure valve cap
    ctx.fillStyle = "#e0bc6c";
    ctx.fillRect(t.x + t.w / 2 - 9, t.y - 9, 18, 9);
    ctx.strokeRect(t.x + t.w / 2 - 9, t.y - 9, 18, 9);

    // Vertical sight-glass pressure level inside tank
    const glassX = t.x + t.w / 2 - 9;
    const glassY = t.y + 27;
    const glassW = 18;
    const glassH = 42;
    ctx.fillStyle = "#0e151a";
    ctx.beginPath();
    ctx.roundRect(glassX, glassY, glassW, glassH, 4);
    ctx.fill();

    const fillH = Math.max(4, glassH * t.fill);
    const fillColor = manometer.isBalanced ? "#5be3a2" : "#44d4f2";
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    ctx.roundRect(glassX + 2, glassY + glassH - fillH, glassW - 4, fillH, 2);
    ctx.fill();

    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(glassX, glassY, glassW, glassH, 4);
    ctx.stroke();

    // Multi-section brass divider band inside tank (Upper / Lower chamber, Phase 21)
    ctx.fillStyle = "#5a4220";
    ctx.fillRect(t.x + 2, t.y + t.h / 2 - 2, t.w - 4, 4);

    // Tank label & multi-section kPa readout
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4dca0";
    ctx.font = "bold 10px Georgia, serif";
    ctx.fillText(t.label, t.x + t.w / 2, t.y + 10);

    const upperKpa = Math.min(99, Math.max(0, Math.round(t.kpa * 1.06)));
    const lowerKpa = Math.min(99, Math.max(0, Math.round(t.kpa * 0.94)));
    ctx.fillStyle = upperKpa >= 82 ? "#ff7666" : manometer.isBalanced ? "#7cf2b4" : "#7be8ff";
    ctx.font = "bold 9.5px monospace";
    ctx.fillText(`U:${upperKpa} L:${lowerKpa}`, t.x + t.w / 2, t.y + t.h - 10);

    ctx.restore();
  }
}

function calculateScore() {
  const timeBonus = Math.round(remainingTime * 10);
  const mirrorBonus = getLinkedMirrorCount() * 250;
  const balanceBonus = manometer.isBalanced ? 300 : 0;
  return timeBonus + mirrorBonus + balanceBonus;
}

function drawBlowoutAndFailure() {
  // Draw blowout steam & spark particles
  for (const pt of blowoutParticles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    ctx.save();
    if (pt.kind === "spark") {
      ctx.fillStyle = `rgba(255, 198, 92, ${a})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(220, 232, 238, ${a * 0.55})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (gameState !== "failed") return;

  const totalMirrors = getActiveMirrors().length;
  const linkedCount = getLinkedMirrorCount();
  const score = calculateScore();
  const safetyStatus = blowoutTank === "TIME EXPIRED" ? "TIMEOUT" : "BLOWOUT";

  ctx.save();
  ctx.fillStyle = "rgba(18, 8, 8, 0.78)";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const boxW = 490;
  const boxH = 228;
  const boxX = (WIDTH - boxW) / 2;
  const boxY = (HEIGHT - boxH) / 2;

  ctx.fillStyle = "rgba(28, 12, 12, 0.96)";
  ctx.strokeStyle = "#ff5b4d";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ff7666";
  ctx.font = "bold 28px Georgia, serif";
  ctx.fillText(
    blowoutTank === "TIME EXPIRED" ? "⏱ GAME OVER — TIME UP" : "⚠ GAME OVER — BLOWOUT",
    WIDTH / 2,
    boxY + 38
  );

  ctx.fillStyle = "#f4dca0";
  ctx.font = "14px Georgia, serif";
  ctx.fillText(
    blowoutTank === "TIME EXPIRED"
      ? "Time ran out before the chamber stabilized."
      : `${blowoutTank} exceeded the safe pressure limit.`,
    WIDTH / 2,
    boxY + 72
  );

  // Score, safety status & completed objectives (Phase 26)
  ctx.font = "bold 13px monospace";
  ctx.fillStyle = "#7be8ff";
  ctx.fillText(`FINAL SCORE: ${score}`, WIDTH / 2, boxY + 104);

  ctx.fillStyle = "#ff7666";
  ctx.fillText(`PRESSURE SAFETY: ${safetyStatus}`, WIDTH / 2, boxY + 128);

  ctx.fillStyle = "#d9b778";
  ctx.font = "12px monospace";
  ctx.fillText(
    `OBJECTIVES: Balance ${manometer.isBalanced ? "✓" : "✗"}  •  Mirrors ${linkedCount}/${totalMirrors}`,
    WIDTH / 2,
    boxY + 152
  );

  // Retry button
  const btnW = 160;
  const btnH = 34;
  const btnX = (WIDTH - btnW) / 2;
  const btnY = boxY + 178;
  ctx.fillStyle = "rgba(110, 36, 30, 0.95)";
  ctx.strokeStyle = "#ff7666";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff2ef";
  ctx.font = "bold 13px monospace";
  ctx.fillText("↻ Retry [R]", WIDTH / 2, btnY + btnH / 2 + 0.5);
  ctx.restore();
}

function drawMainspringHazards() {
  if (currentLevel !== 2) return;

  for (const h of mainspringHazards) {
    ctx.save();
    ctx.translate(h.x, h.y);

    // Visible glowing collision area ring
    const pulse = 0.55 + 0.45 * Math.sin(elapsed * 8 + h.phase);
    ctx.strokeStyle = `rgba(255, 102, 72, ${0.42 + pulse * 0.35})`;
    ctx.fillStyle = `rgba(255, 72, 48, ${0.08 + pulse * 0.08})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating spiral mainspring coil
    ctx.rotate(h.angle);
    ctx.strokeStyle = "#d9915c";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let t = 0; t < 16; t += 0.2) {
      const r = 2.5 + t * 1.02;
      const px = Math.cos(t) * r;
      const py = Math.sin(t) * r;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Hot inner highlight
    ctx.strokeStyle = "#ffd18a";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Center steel arbor pin
    ctx.fillStyle = "#ff5b4d";
    ctx.strokeStyle = "#2b1d0c";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}

function drawMirrors() {
  for (const m of getActiveMirrors()) {
    const isLinked = m.steps === m.targetStep;
    ctx.save();

    // Optical/pressure alignment beam connecting mirror to manometer (Phase 15 & Phase 24)
    const isLeftSide = m.id === "M1" || m.id === "M3";
    const beamTargetX = isLeftSide ? manometer.cx - manometer.colOffset : manometer.cx + manometer.colOffset;
    const beamTargetY = manometer.topY + manometer.tubeH * 0.5;
    if (isLinked) {
      ctx.strokeStyle = "rgba(110, 240, 185, 0.58)";
      ctx.lineWidth = 3.5;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -elapsed * 28;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(beamTargetX, beamTargetY);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = "rgba(123, 232, 255, 0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x + Math.cos(m.angle) * 68, m.y + Math.sin(m.angle) * 68);
      ctx.stroke();
    }

    // Connecting brass wire from switch to mirror mount
    ctx.strokeStyle = isLinked ? "rgba(110, 240, 185, 0.72)" : "rgba(217, 183, 120, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(m.switchX, m.switchY - 10);
    ctx.lineTo(m.x, m.y);
    ctx.stroke();

    // Mirror mount hub
    ctx.fillStyle = "#5a4220";
    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating mirror panel (exact 45° steps with smooth animation)
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.angle);

    // Brass gimbal frame
    ctx.fillStyle = "#c89d54";
    ctx.strokeStyle = "#2b1d0c";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-m.w / 2, -m.h / 2, m.w, m.h, 3);
    ctx.fill();
    ctx.stroke();

    // Reflective silver-cyan glass face
    const glassGrad = ctx.createLinearGradient(-m.w / 2, 0, m.w / 2, 0);
    glassGrad.addColorStop(0, "#7bc6d9");
    glassGrad.addColorStop(0.45, "#eefbff");
    glassGrad.addColorStop(1, "#55a4bd");
    ctx.fillStyle = glassGrad;
    ctx.fillRect(-m.w / 2 + 4, -m.h / 2 + 1.5, m.w - 8, 3.5);

    // Orientation reference ring with 45° tick marks (Phase 14)
    ctx.strokeStyle = "rgba(217, 183, 120, 0.25)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.arc(m.x, m.y, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let k = 0; k < 8; k++) {
      const ka = k * (Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(ka) * 25, m.y + Math.sin(ka) * 25);
      ctx.lineTo(m.x + Math.cos(ka) * 30, m.y + Math.sin(ka) * 30);
      ctx.strokeStyle = k === m.steps ? "#7be8ff" : "rgba(217, 183, 120, 0.35)";
      ctx.lineWidth = k === m.steps ? 2 : 1;
      ctx.stroke();
    }

    // Center pivot pin
    ctx.fillStyle = "#f4dca0";
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Functional toggle switch badge with lever state & clear orientation readout
    const deg = m.steps * 45;
    const dirLabel = ORIENTATIONS[m.steps];
    ctx.fillStyle = m.flash > 0 ? `rgba(60, 120, 130, ${0.7 + m.flash * 0.3})` : "rgba(32, 26, 18, 0.92)";
    ctx.strokeStyle = m.flash > 0 ? "#7be8ff" : "#d9b778";
    ctx.lineWidth = m.flash > 0 ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.roundRect(m.switchX - 36, m.switchY - 12, 72, 24, 4);
    ctx.fill();
    ctx.stroke();

    // Physical toggle dot indicator (flips left/right on every activation)
    const dotX = m.toggleOn ? m.switchX + 27 : m.switchX - 27;
    ctx.fillStyle = m.toggleOn ? "#7cf2b4" : "#f0b85e";
    ctx.beginPath();
    ctx.arc(dotX, m.switchY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#7be8ff";
    ctx.font = "bold 9.5px monospace";
    ctx.fillText(`[${m.keyLabel}] ${deg}° ${dirLabel}`, m.switchX, m.switchY + 0.5);

    ctx.restore();
  }
}

function drawGuidanceHints() {
  if (gameState === "failed") return;

  const isDanger = Math.abs(manometer.pressure) >= WARN_PRESSURE;
  const linkedCount = getLinkedMirrorCount();
  let hintText = "";
  let hintColor = "#f4dca0";
  let borderColor = "rgba(217, 183, 120, 0.45)";

  if (isDanger) {
    const highTank = manometer.pressure < 0 ? "TANK A" : "TANK B";
    const fixKey = manometer.pressure < 0 ? "[E]/[+]" : "[Q]/[−]";
    hintText = `⚠ ${highTank} HIGH! Press ${fixKey} or [R] NOW to equalize and prevent a blowout.`;
    hintColor = "#ff8575";
    borderColor = "rgba(255, 92, 66, 0.78)";
  } else if (!manometer.isBalanced) {
    hintText = "TIP: Match both U-tube liquid heights to balance pressure — use [Q]/[−], [E]/[+], Scroll, or [R].";
    hintColor = "#7be8ff";
    borderColor = "rgba(123, 232, 255, 0.55)";
  } else if (linkedCount < 2) {
    hintText = "✓ Pressure balanced! Now press [1] / [2] (or click mirrors) to align both beams to the manometer.";
    hintColor = "#7cf2b4";
    borderColor = "rgba(110, 232, 168, 0.55)";
  } else {
    hintText = "★ Both tanks are safe and all mirrors are linked! Keep ΔP near 0 kPa to avoid blowouts.";
    hintColor = "#7cf2b4";
    borderColor = "rgba(110, 232, 168, 0.65)";
  }

  ctx.save();
  const boxW = 780;
  const boxH = 26;
  const boxX = (WIDTH - boxW) / 2;
  const boxY = HEIGHT - 54;

  ctx.fillStyle = "rgba(14, 16, 20, 0.84)";
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 5);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = hintColor;
  ctx.font = "bold 11px Georgia, serif";
  ctx.fillText(hintText, WIDTH / 2, boxY + boxH / 2 + 0.5);
  ctx.restore();
}

function drawHUD() {
  const leftKpa = Math.round(50 - manometer.pressure * 40);
  const rightKpa = Math.round(50 + manometer.pressure * 40);
  const deltaP = rightKpa - leftKpa;
  const deltaSign = deltaP > 0 ? "+" : "";

  const mins = Math.floor(remainingTime / 60);
  const secs = Math.floor(remainingTime % 60);
  const timeStr = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const linkedCount = getLinkedMirrorCount();
  const progressDone = linkedCount + (manometer.isBalanced ? 1 : 0);
  const progressPct = progressDone / 3;

  ctx.save();

  // Top translucent brass-bordered HUD bar
  const hudX = 40;
  const hudY = 30;
  const hudW = WIDTH - 80;
  const hudH = 38;

  ctx.fillStyle = "rgba(14, 16, 20, 0.86)";
  ctx.strokeStyle = "rgba(217, 183, 120, 0.55)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(hudX, hudY, hudW, hudH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = "middle";
  const midY = hudY + hudH / 2;

  // Level
  ctx.textAlign = "left";
  ctx.fillStyle = "#d9b778";
  ctx.font = "bold 11px Georgia, serif";
  ctx.fillText(`LVL ${String(currentLevel).padStart(2, "0")}`, hudX + 14, midY);

  // Tank Pressures
  ctx.fillStyle = Math.abs(manometer.pressure) >= WARN_PRESSURE ? "#ff7666" : "#7be8ff";
  ctx.font = "bold 11px monospace";
  ctx.fillText(`A:${leftKpa}kPa  B:${rightKpa}kPa`, hudX + 82, midY);

  // Liquid Balance
  ctx.fillStyle = manometer.isBalanced ? "#7cf2b4" : "#f0c46c";
  ctx.fillText(
    manometer.isBalanced ? "BALANCED (0)" : `ΔP:${deltaSign}${deltaP}`,
    hudX + 258,
    midY
  );

  // Switch Status
  const m1 = mirrors[0];
  const m2 = mirrors[1];
  const m1Txt = `SW1:${m1.toggleOn ? "ON" : "OFF"} ${m1.steps * 45}°`;
  const m2Txt = `SW2:${m2.toggleOn ? "ON" : "OFF"} ${m2.steps * 45}°`;
  ctx.fillStyle = m1.steps === m1.targetStep ? "#7cf2b4" : "#b8d9e3";
  ctx.fillText(m1Txt, hudX + 382, midY);
  ctx.fillStyle = m2.steps === m2.targetStep ? "#7cf2b4" : "#b8d9e3";
  ctx.fillText(m2Txt, hudX + 492, midY);

  // Puzzle Progress bar
  const barX = hudX + 610;
  const barY = midY + 4;
  const barW = 112;
  const barH = 7;
  ctx.fillStyle = "#d9b778";
  ctx.font = "bold 9.5px monospace";
  ctx.fillText(`PROGRESS ${progressDone}/3`, barX, midY - 7);

  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 3);
  ctx.fill();

  ctx.fillStyle = progressDone === 3 ? "#7cf2b4" : "#5ee6ff";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW * progressPct, barH, 3);
  ctx.fill();

  // Remaining Time
  ctx.textAlign = "right";
  ctx.fillStyle = remainingTime <= 20 ? "#ff7666" : remainingTime <= 45 ? "#f0c46c" : "#f4dca0";
  ctx.font = "bold 12px monospace";
  ctx.fillText(`TIME ${timeStr}`, hudX + hudW - 14, midY);

  // Mute / Unmute toggle button below the HUD right edge (Phase 28)
  ctx.fillStyle = isMuted ? "rgba(62, 26, 26, 0.9)" : "rgba(26, 36, 30, 0.9)";
  ctx.strokeStyle = isMuted ? "#ff7666" : "#7cf2b4";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(muteBtnRect.x, muteBtnRect.y, muteBtnRect.w, muteBtnRect.h, 4);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = isMuted ? "#ff9988" : "#7cf2b4";
  ctx.font = "bold 10px monospace";
  ctx.fillText(isMuted ? "🔇 MUTED [M]" : "🔊 SFX [M]", muteBtnRect.x + muteBtnRect.w / 2, muteBtnRect.y + muteBtnRect.h / 2 + 0.5);

  ctx.restore();
}

function drawLevelComplete() {
  // Draw celebration sparkles
  for (const pt of successParticles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (gameState !== "complete") return;

  ctx.save();
  ctx.fillStyle = "rgba(8, 18, 14, 0.72)";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const boxW = 480;
  const boxH = 164;
  const boxX = (WIDTH - boxW) / 2;
  const boxY = (HEIGHT - boxH) / 2;

  ctx.fillStyle = "rgba(14, 28, 22, 0.95)";
  ctx.strokeStyle = "#7cf2b4";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#7cf2b4";
  ctx.font = "bold 28px Georgia, serif";
  ctx.fillText(
    currentLevel >= 4 ? "★ VICTORY — GRAND FINALE" : `★ LEVEL ${currentLevel} COMPLETE`,
    WIDTH / 2,
    boxY + 22
  );

  const totalMirrors = getActiveMirrors().length;
  const linkedCount = getLinkedMirrorCount();
  const score = calculateScore();

  ctx.fillStyle = "#f4dca0";
  ctx.font = "14px Georgia, serif";
  ctx.fillText(
    currentLevel >= 4
      ? "Master horologist! All 4 chambers stabilized!"
      : "Chamber stabilized at safe pressure!",
    WIDTH / 2,
    boxY + 54
  );

  ctx.font = "bold 13px monospace";
  ctx.fillStyle = "#7be8ff";
  ctx.fillText(`FINAL SCORE: ${score}`, WIDTH / 2, boxY + 80);

  ctx.fillStyle = "#7cf2b4";
  ctx.fillText("PRESSURE SAFETY: SAFE", WIDTH / 2, boxY + 100);

  ctx.fillStyle = "#d9b778";
  ctx.font = "11.5px monospace";
  ctx.fillText(
    `OBJECTIVES: Balance ✓  •  Mirrors ${linkedCount}/${totalMirrors}`,
    WIDTH / 2,
    boxY + 118
  );

  // Retry & Continue / Play Again buttons (Phase 26)
  const retryW = 140;
  const contW = 210;
  const btnH = 34;
  const btnY = boxY + 132;
  const retryX = WIDTH / 2 - (retryW + contW + 14) / 2;
  const contX = retryX + retryW + 14;

  ctx.fillStyle = "rgba(44, 34, 20, 0.95)";
  ctx.strokeStyle = "#d9b778";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(retryX, btnY, retryW, btnH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f4dca0";
  ctx.font = "bold 12px monospace";
  ctx.fillText("↻ Retry [R]", retryX + retryW / 2, btnY + btnH / 2 + 0.5);

  ctx.fillStyle = "rgba(42, 92, 68, 0.95)";
  ctx.strokeStyle = "#7cf2b4";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(contX, btnY, contW, btnH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#eefef6";
  ctx.font = "bold 12px monospace";
  ctx.fillText(
    currentLevel >= 4 ? "Play Again (Lvl 1) ▶" : `Continue to Lvl ${currentLevel + 1} ▶`,
    contX + contW / 2,
    btnY + btnH / 2 + 0.5
  );
  ctx.restore();
}

function drawWarningVignette() {
  if (gameState !== "playing") return;

  const isPressureDanger = Math.abs(manometer.pressure) >= WARN_PRESSURE;
  const isTimeLow = remainingTime <= 15;
  if (!isPressureDanger && !isTimeLow) return;

  const pulse = 0.5 + 0.5 * Math.sin(elapsed * (isPressureDanger ? 10 : 6));
  const alpha = (isPressureDanger ? 0.22 : 0.14) * pulse;

  ctx.save();
  const vig = ctx.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    WIDTH * 0.25,
    WIDTH / 2,
    HEIGHT / 2,
    WIDTH * 0.62
  );
  vig.addColorStop(0, "rgba(255, 60, 40, 0)");
  vig.addColorStop(1, `rgba(255, 60, 40, ${alpha})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.restore();
}

function drawMenuButton(b, accent = "#d9b778", fill = "rgba(38, 30, 18, 0.94)") {
  ctx.fillStyle = fill;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 6);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f4dca0";
  ctx.font = "bold 13px monospace";
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 0.5);
}

function drawMenuAndPauseOverlays() {
  if (gameState === "menu") {
    ctx.save();
    ctx.fillStyle = "rgba(10, 12, 16, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "rgba(20, 18, 16, 0.94)";
    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(WIDTH / 2 - 210, 118, 420, 268, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4dca0";
    ctx.font = "bold 28px Georgia, serif";
    ctx.fillText("Horology Manometer", WIDTH / 2, 158);
    ctx.fillStyle = "#7be8ff";
    ctx.font = "bold 14px monospace";
    ctx.fillText("G1412  •  CLOCKWORK SIMULATION", WIDTH / 2, 186);

    drawMenuButton(menuButtons.start, "#7cf2b4", "rgba(32, 72, 54, 0.95)");
    drawMenuButton(menuButtons.howto);
    drawMenuButton(menuButtons.lvl1, "#7be8ff");
    drawMenuButton(menuButtons.lvl2, "#f0c46c");
    drawMenuButton(menuButtons.lvl3, "#ff9955");
    drawMenuButton(menuButtons.lvl4, "#ff6b6b");
    ctx.restore();
  } else if (gameState === "howto") {
    ctx.save();
    ctx.fillStyle = "rgba(10, 12, 16, 0.8)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "rgba(20, 18, 16, 0.96)";
    ctx.strokeStyle = "#7be8ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(WIDTH / 2 - 260, 128, 520, 266, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#7be8ff";
    ctx.font = "bold 22px Georgia, serif";
    ctx.fillText("How to Play", WIDTH / 2, 162);

    ctx.fillStyle = "#f4dca0";
    ctx.font = "13px monospace";
    const lines = [
      "WASD / Arrows : Move mechanical explorer",
      "[Q]/[−] & [E]/[+] / Scroll : Adjust U-tube pressure",
      "[R] : Equalize / Reset current level",
      "[1][2] (Lvl 1) & [3][4] (Lvl 2) : Rotate mirrors 45°",
      "Avoid red slipping coils in Level 2 (slows movement)",
      "[ESC] : Pause / Resume   •   Click anywhere to go back",
    ];
    lines.forEach((line, idx) => {
      ctx.fillText(line, WIDTH / 2, 206 + idx * 27);
    });
    ctx.restore();
  } else if (gameState === "paused") {
    ctx.save();
    ctx.fillStyle = "rgba(10, 12, 16, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "rgba(20, 18, 16, 0.95)";
    ctx.strokeStyle = "#d9b778";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(WIDTH / 2 - 170, 152, 340, 226, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4dca0";
    ctx.font = "bold 26px Georgia, serif";
    ctx.fillText("PAUSED", WIDTH / 2, 190);

    drawMenuButton(pauseButtons.resume, "#7cf2b4", "rgba(32, 72, 54, 0.95)");
    drawMenuButton(pauseButtons.restart, "#7be8ff");
    drawMenuButton(pauseButtons.menu);
    ctx.restore();
  }
}

function render() {
  ctx.save();
  if (shakeTime > 0) {
    const mag = shakeTime * 14;
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }

  drawBackground();

  // Draw rotating gears (background & midground)
  for (const gear of gears) {
    drawGear(gear);
  }

  drawClockworkParts();

  // Draw linked pressure tanks & connecting pipes
  drawPressureTanks();

  // Draw interactive mirror panels & toggle switches
  drawMirrors();

  // Draw interactive escapement-pallet manometer
  drawManometer();

  // Draw moving slipping mainspring coil hazards (Level 2)
  drawMainspringHazards();

  // Draw metallic platforms
  for (const platform of platforms) {
    drawPlatform(platform);
  }

  // Draw mechanical explorer character
  drawCharacter();

  drawFrameAndCorners();
  drawWarningVignette();
  drawHUD();
  drawGuidanceHints();
  if (gameState === "menu") {
    drawTitle();
  }
  drawLevelComplete();
  drawBlowoutAndFailure();
  drawMenuAndPauseOverlays();
  ctx.restore();
}

function gameLoop(timestamp) {
  if (!lastTime) {
    lastTime = timestamp;
  }
  const dt = (timestamp - lastTime) / 1000;
  lastTime = timestamp;

  update(dt);
  render();

  // Initialize Level 1 data, then open on the Main Menu (Phase 27)
loadLevel(1);
gameState = "menu";

requestAnimationFrame(gameLoop);
}

// Initialize Level 1 data, then open on the Main Menu (Phase 27)
loadLevel(1);
gameState = "menu";

requestAnimationFrame(gameLoop);
