/**
 * Asteroid Dodger - 3D Lane-based Dodging Game
 * Built with Three.js
 */

import * as THREE from 'three';

// ============================================
// Constants
// ============================================
const LANES = [-2.5, 0, 2.5];
const LANE_SWITCH_SPEED = 10;
const PLAYER_Z = 2;
const SPAWN_Z = -80;
const DESPAWN_Z = 8;
const BASE_ROCK_SPEED = 18;
const BASE_SPAWN_INTERVAL = 1.2; // seconds
const DAMAGE_AMOUNT = 20;
const HEAL_AMOUNT = 30;
const INVINCIBLE_DURATION = 5;
const POWERUP_SPAWN_MIN = 12;
const POWERUP_SPAWN_MAX = 22;
const COLLISION_Z_THRESHOLD = 1.8;
const ROAD_WIDTH = 10;
const ROAD_LENGTH = 120;

// ============================================
// Game State
// ============================================
const state = {
  phase: 'start', // 'start' | 'playing' | 'gameover'
  health: 100,
  score: 0,
  elapsedTime: 0,
  currentLane: 1, // 0=left, 1=center, 2=right
  targetLaneX: 0,
  invincible: false,
  invincibleTimer: 0,
  rocks: [],
  powerups: [],
  rockSpawnTimer: 0,
  powerupSpawnTimer: randomRange(POWERUP_SPAWN_MIN, POWERUP_SPAWN_MAX),
  highScore: parseInt(localStorage.getItem('asteroidDodgerHighScore') || '0', 10),
  damageCooldown: 0, // brief cooldown to prevent multi-hit
};

// ============================================
// DOM Elements
// ============================================
const startScreen = document.getElementById('start-screen');
const startBtn = document.getElementById('start-btn');
const hudEl = document.getElementById('hud');
const healthBar = document.getElementById('health-bar');
const healthText = document.getElementById('health-text');
const scoreDisplay = document.getElementById('score-display');
const invincibleIndicator = document.getElementById('invincible-indicator');
const difficultyBadge = document.getElementById('difficulty-badge');
const gameoverScreen = document.getElementById('gameover-screen');
const finalScore = document.getElementById('final-score');
const highScoreEl = document.getElementById('high-score');
const survivalTime = document.getElementById('survival-time');
const restartBtn = document.getElementById('restart-btn');
const container = document.getElementById('game-container');

// ============================================
// Three.js Setup
// ============================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0e1a);
scene.fog = new THREE.Fog(0x0a0e1a, 30, 90);

const camera = new THREE.PerspectiveCamera(
  65,
  window.innerWidth / window.innerHeight,
  0.1,
  200
);
camera.position.set(0, 6.5, 9);
camera.lookAt(0, 0, -12);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// ============================================
// Lighting
// ============================================
const ambientLight = new THREE.AmbientLight(0x334466, 0.8);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
dirLight.position.set(5, 15, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
dirLight.shadow.camera.near = 1;
dirLight.shadow.camera.far = 50;
dirLight.shadow.camera.left = -15;
dirLight.shadow.camera.right = 15;
dirLight.shadow.camera.top = 15;
dirLight.shadow.camera.bottom = -15;
scene.add(dirLight);

const backLight = new THREE.DirectionalLight(0x4488ff, 0.3);
backLight.position.set(-3, 5, -10);
scene.add(backLight);

// ============================================
// Road / Ground
// ============================================
function createRoad() {
  // Main road surface
  const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_LENGTH);
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a2e,
    roughness: 0.9,
    metalness: 0.1,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.01, -ROAD_LENGTH / 2 + 10);
  road.receiveShadow = true;
  scene.add(road);

  // Lane dividers
  const dividerMat = new THREE.MeshStandardMaterial({
    color: 0x3a3a5c,
    emissive: 0x1a1a3c,
    roughness: 0.5,
  });

  for (let i = 0; i < 2; i++) {
    const x = (LANES[i] + LANES[i + 1]) / 2;
    // Dashed line segments
    for (let z = 5; z > -ROAD_LENGTH + 10; z -= 4) {
      const dashGeo = new THREE.PlaneGeometry(0.08, 1.5);
      const dash = new THREE.Mesh(dashGeo, dividerMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.01, z);
      scene.add(dash);
    }
  }

  // Road edges (glowing lines)
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x7b2ff7,
    emissive: 0x7b2ff7,
    emissiveIntensity: 0.6,
    roughness: 0.3,
  });

  for (const side of [-1, 1]) {
    const edgeGeo = new THREE.PlaneGeometry(0.12, ROAD_LENGTH);
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(side * (ROAD_WIDTH / 2), 0.01, -ROAD_LENGTH / 2 + 10);
    scene.add(edge);
  }

  // Side ground planes
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x080810,
    roughness: 1,
  });
  for (const side of [-1, 1]) {
    const groundGeo = new THREE.PlaneGeometry(40, ROAD_LENGTH);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(side * (ROAD_WIDTH / 2 + 20), -0.05, -ROAD_LENGTH / 2 + 10);
    scene.add(ground);
  }
}
createRoad();

// ============================================
// Starfield background
// ============================================
function createStarfield() {
  const starCount = 500;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 200;
    positions[i * 3 + 1] = Math.random() * 80 + 10;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 200;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.3,
    sizeAttenuation: true,
  });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);
  return stars;
}
const starfield = createStarfield();

// ============================================
// Player Ship
// ============================================
let player;
let playerGlow;

function createPlayer() {
  player = new THREE.Group();

  // Main body
  const bodyGeo = new THREE.BoxGeometry(0.8, 0.3, 1.6);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x00d4ff,
    metalness: 0.7,
    roughness: 0.2,
    emissive: 0x003344,
    emissiveIntensity: 0.3,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.25;
  body.castShadow = true;
  player.add(body);

  // Cockpit (top)
  const cockpitGeo = new THREE.SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const cockpitMat = new THREE.MeshStandardMaterial({
    color: 0x44aaff,
    metalness: 0.9,
    roughness: 0.1,
    transparent: true,
    opacity: 0.7,
  });
  const cockpit = new THREE.Mesh(cockpitGeo, cockpitMat);
  cockpit.position.set(0, 0.4, -0.1);
  player.add(cockpit);

  // Wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.lineTo(-1.2, -0.3);
  wingShape.lineTo(-0.8, 0);
  wingShape.lineTo(-1.2, 0.1);
  wingShape.lineTo(0, 0.05);
  const wingExtrudeSettings = { depth: 0.08, bevelEnabled: false };
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, wingExtrudeSettings);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x0088cc,
    metalness: 0.6,
    roughness: 0.3,
    emissive: 0x002233,
  });

  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.rotation.x = -Math.PI / 2;
  leftWing.position.set(0.4, 0.2, 0.2);
  leftWing.castShadow = true;
  player.add(leftWing);

  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.rotation.x = -Math.PI / 2;
  rightWing.rotation.y = Math.PI;
  rightWing.position.set(-0.4, 0.2, 0.2);
  rightWing.castShadow = true;
  player.add(rightWing);

  // Engine glow (back)
  const engineGeo = new THREE.CylinderGeometry(0.15, 0.2, 0.3, 8);
  const engineMat = new THREE.MeshStandardMaterial({
    color: 0xff6600,
    emissive: 0xff4400,
    emissiveIntensity: 1.5,
  });
  const engineL = new THREE.Mesh(engineGeo, engineMat);
  engineL.position.set(-0.2, 0.25, 0.85);
  engineL.rotation.x = Math.PI / 2;
  player.add(engineL);

  const engineR = engineL.clone();
  engineR.position.x = 0.2;
  player.add(engineR);

  // Engine point light
  const engineLight = new THREE.PointLight(0xff6600, 1, 5);
  engineLight.position.set(0, 0.3, 1.2);
  player.add(engineLight);

  // Position player
  player.position.set(LANES[state.currentLane], 0, PLAYER_Z);
  scene.add(player);

  // Invincible glow (hidden by default)
  playerGlow = new THREE.PointLight(0xffd700, 0, 8);
  playerGlow.position.set(0, 0.5, 0);
  player.add(playerGlow);
}
createPlayer();

// ============================================
// Obstacle (Rock) Factory
// ============================================
function createRock() {
  const group = new THREE.Group();

  // Irregular rock shape from multiple merged geometries
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x666677,
    roughness: 0.9,
    metalness: 0.1,
    flatShading: true,
  });

  const numChunks = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < numChunks; i++) {
    const size = 0.3 + Math.random() * 0.5;
    const geo = new THREE.DodecahedronGeometry(size, 0);
    // Distort vertices for rocky look
    const positions = geo.attributes.position;
    for (let j = 0; j < positions.count; j++) {
      positions.setX(j, positions.getX(j) + (Math.random() - 0.5) * 0.15);
      positions.setY(j, positions.getY(j) + (Math.random() - 0.5) * 0.15);
      positions.setZ(j, positions.getZ(j) + (Math.random() - 0.5) * 0.15);
    }
    geo.computeVertexNormals();

    const chunk = new THREE.Mesh(geo, rockMat);
    chunk.position.set(
      (Math.random() - 0.5) * 0.3,
      (Math.random() - 0.5) * 0.3,
      (Math.random() - 0.5) * 0.3
    );
    chunk.rotation.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI
    );
    chunk.castShadow = true;
    group.add(chunk);
  }

  return group;
}

function spawnRock() {
  const rock = createRock();
  const laneIndex = Math.floor(Math.random() * 3);
  rock.position.set(LANES[laneIndex], 0.5, SPAWN_Z);
  rock.userData = { lane: laneIndex, rotSpeed: (Math.random() - 0.5) * 2 };
  scene.add(rock);
  state.rocks.push(rock);
}

// ============================================
// Power-up Factory
// ============================================
function createPowerup(type) {
  const group = new THREE.Group();

  const isHeal = type === 'heal';
  const color = isHeal ? 0x2ed573 : 0xffd700;
  const emissive = isHeal ? 0x00aa44 : 0xcc9900;

  // Main sphere
  const sphereGeo = new THREE.IcosahedronGeometry(0.4, 1);
  const sphereMat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 0.8,
    metalness: 0.4,
    roughness: 0.2,
    transparent: true,
    opacity: 0.85,
  });
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphere.castShadow = true;
  group.add(sphere);

  // Outer ring
  const ringGeo = new THREE.TorusGeometry(0.6, 0.05, 8, 24);
  const ringMat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 1,
    metalness: 0.8,
    roughness: 0.1,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  group.add(ring);

  // Point light
  const light = new THREE.PointLight(color, 1.5, 6);
  group.add(light);

  return group;
}

function spawnPowerup() {
  const type = Math.random() < 0.6 ? 'heal' : 'invincible';
  const powerup = createPowerup(type);
  const laneIndex = Math.floor(Math.random() * 3);
  powerup.position.set(LANES[laneIndex], 1, SPAWN_Z);
  powerup.userData = { lane: laneIndex, type };
  scene.add(powerup);
  state.powerups.push(powerup);
}

// ============================================
// Difficulty System
// ============================================
function getDifficulty() {
  const t = state.elapsedTime;
  const level = Math.floor(t / 30) + 1;
  const speedMultiplier = 1 + t * 0.015;
  const spawnMultiplier = Math.max(0.25, 1 - t * 0.008);
  const multiSpawn = t > 60 ? Math.min(3, 1 + Math.floor((t - 60) / 45)) : 1;
  return { level, speedMultiplier, spawnMultiplier, multiSpawn };
}

// ============================================
// Collision Detection
// ============================================
function checkCollisions() {
  const playerLane = state.currentLane;
  const playerX = player.position.x;
  const playerZ = player.position.z;

  // Rock collisions
  for (let i = state.rocks.length - 1; i >= 0; i--) {
    const rock = state.rocks[i];
    const rz = rock.position.z;
    const rx = rock.position.x;

    // Remove if past player
    if (rz > DESPAWN_Z) {
      scene.remove(rock);
      disposeGroup(rock);
      state.rocks.splice(i, 1);
      continue;
    }

    // Collision check
    if (state.damageCooldown <= 0) {
      const dx = Math.abs(rx - playerX);
      const dz = Math.abs(rz - playerZ);
      if (dx < 1.2 && dz < COLLISION_Z_THRESHOLD) {
        if (!state.invincible) {
          takeDamage(DAMAGE_AMOUNT);
          state.damageCooldown = 0.5; // brief immunity after hit
        }
        // Remove rock on hit
        scene.remove(rock);
        disposeGroup(rock);
        state.rocks.splice(i, 1);
      }
    }
  }

  // Powerup collisions
  for (let i = state.powerups.length - 1; i >= 0; i--) {
    const pu = state.powerups[i];
    const pz = pu.position.z;
    const px = pu.position.x;

    if (pz > DESPAWN_Z) {
      scene.remove(pu);
      disposeGroup(pu);
      state.powerups.splice(i, 1);
      continue;
    }

    const dx = Math.abs(px - playerX);
    const dz = Math.abs(pz - playerZ);
    if (dx < 1.5 && dz < COLLISION_Z_THRESHOLD) {
      collectPowerup(pu.userData.type);
      scene.remove(pu);
      disposeGroup(pu);
      state.powerups.splice(i, 1);
    }
  }
}

function disposeGroup(group) {
  group.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
}

// ============================================
// Damage & Healing
// ============================================
function takeDamage(amount) {
  state.health = Math.max(0, state.health - amount);
  updateHealthBar();
  showDamageFlash();

  if (state.health <= 0) {
    gameOver();
  }
}

function heal(amount) {
  state.health = Math.min(100, state.health + amount);
  updateHealthBar();
  showPickupFlash('heal');
}

function activateInvincibility() {
  state.invincible = true;
  state.invincibleTimer = INVINCIBLE_DURATION;
  invincibleIndicator.classList.remove('hidden');
  playerGlow.intensity = 3;
  showPickupFlash('invincible');
}

function collectPowerup(type) {
  if (type === 'heal') {
    heal(HEAL_AMOUNT);
    state.score += 50;
  } else if (type === 'invincible') {
    activateInvincibility();
    state.score += 100;
  }
}

// ============================================
// Visual Effects
// ============================================
function showDamageFlash() {
  const flash = document.createElement('div');
  flash.className = 'damage-flash';
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 350);
}

function showPickupFlash(type) {
  const flash = document.createElement('div');
  flash.className = 'pickup-flash' + (type === 'invincible' ? ' invincible' : '');
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 350);
}

// ============================================
// HUD Updates
// ============================================
function updateHealthBar() {
  const pct = state.health;
  healthBar.style.width = pct + '%';
  healthText.textContent = Math.round(pct);

  // Color based on health
  if (pct > 60) {
    healthBar.style.background = 'linear-gradient(90deg, #2ed573, #7bed9f)';
    healthBar.style.boxShadow = '0 0 8px rgba(46, 213, 115, 0.4)';
  } else if (pct > 30) {
    healthBar.style.background = 'linear-gradient(90deg, #ffa502, #ffc048)';
    healthBar.style.boxShadow = '0 0 8px rgba(255, 165, 2, 0.4)';
  } else {
    healthBar.style.background = 'linear-gradient(90deg, #ff4757, #ff6b81)';
    healthBar.style.boxShadow = '0 0 8px rgba(255, 71, 87, 0.5)';
  }
}

function updateScore() {
  scoreDisplay.textContent = Math.floor(state.score);
}

function updateDifficulty() {
  const diff = getDifficulty();
  difficultyBadge.textContent = 'LV.' + diff.level;
}

// ============================================
// Game State Transitions
// ============================================
function startGame() {
  state.phase = 'playing';
  startScreen.classList.add('hidden');
  hudEl.classList.remove('hidden');
  gameoverScreen.classList.add('hidden');
  resetGameState();
}

function gameOver() {
  state.phase = 'gameover';

  // Update high score
  const finalScoreVal = Math.floor(state.score);
  if (finalScoreVal > state.highScore) {
    state.highScore = finalScoreVal;
    localStorage.setItem('asteroidDodgerHighScore', String(state.highScore));
  }

  // Show game over screen
  finalScore.textContent = finalScoreVal;
  highScoreEl.textContent = state.highScore;
  survivalTime.textContent = Math.floor(state.elapsedTime) + 's';
  gameoverScreen.classList.remove('hidden');
  hudEl.classList.add('hidden');
}

function restartGame() {
  // Clear all obstacles and powerups
  state.rocks.forEach((r) => {
    scene.remove(r);
    disposeGroup(r);
  });
  state.powerups.forEach((p) => {
    scene.remove(p);
    disposeGroup(p);
  });

  gameoverScreen.classList.add('hidden');
  hudEl.classList.remove('hidden');
  resetGameState();
  state.phase = 'playing';
}

function resetGameState() {
  state.health = 100;
  state.score = 0;
  state.elapsedTime = 0;
  state.currentLane = 1;
  state.targetLaneX = LANES[1];
  state.invincible = false;
  state.invincibleTimer = 0;
  state.rocks = [];
  state.powerups = [];
  state.rockSpawnTimer = 0;
  state.powerupSpawnTimer = randomRange(POWERUP_SPAWN_MIN, POWERUP_SPAWN_MAX);
  state.damageCooldown = 0;

  player.position.set(LANES[1], 0, PLAYER_Z);
  playerGlow.intensity = 0;
  invincibleIndicator.classList.add('hidden');

  updateHealthBar();
  updateScore();
  updateDifficulty();
}

// ============================================
// Input Handling
// ============================================
const keys = {};

function moveLeft() {
  if (state.currentLane > 0) {
    state.currentLane--;
    state.targetLaneX = LANES[state.currentLane];
  }
}

function moveRight() {
  if (state.currentLane < 2) {
    state.currentLane++;
    state.targetLaneX = LANES[state.currentLane];
  }
}

document.addEventListener('keydown', (e) => {
  if (keys[e.code]) return;
  keys[e.code] = true;

  if (state.phase === 'start') {
    startGame();
    return;
  }

  if (state.phase === 'gameover') {
    if (e.code === 'KeyR' || e.code === 'Space') {
      restartGame();
    }
    return;
  }

  if (state.phase === 'playing') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      moveLeft();
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      moveRight();
    }
  }
});

document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

// Touch / click controls
let touchStartX = 0;

container.addEventListener('touchstart', (e) => {
  touchStartX = e.touches[0].clientX;
}, { passive: true });

container.addEventListener('touchend', (e) => {
  if (state.phase !== 'playing') return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  if (Math.abs(dx) > 30) {
    if (dx < 0) moveLeft();
    else moveRight();
  }
}, { passive: true });

// Click left/right side of screen
container.addEventListener('click', (e) => {
  if (state.phase !== 'playing') return;
  const x = e.clientX;
  if (x < window.innerWidth / 3) moveLeft();
  else if (x > window.innerWidth * 2 / 3) moveRight();
});

// Buttons
startBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  startGame();
});

restartBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  restartGame();
});

// ============================================
// Window Resize (Feature #5)
// ============================================
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}
window.addEventListener('resize', onResize);

// ============================================
// Utility
// ============================================
function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

// ============================================
// Game Loop
// ============================================
let lastTime = 0;

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);

  const dt = Math.min((timestamp - lastTime) / 1000, 0.1); // cap delta
  lastTime = timestamp;

  if (state.phase === 'playing') {
    updatePlaying(dt);
  }

  // Animate starfield slowly
  starfield.rotation.y += dt * 0.005;

  renderer.render(scene, camera);
}

function updatePlaying(dt) {
  state.elapsedTime += dt;
  state.score += dt * 10;

  // -- Player movement (smooth lerp) --
  const dx = state.targetLaneX - player.position.x;
  if (Math.abs(dx) > 0.01) {
    player.position.x += dx * LANE_SWITCH_SPEED * dt;
  } else {
    player.position.x = state.targetLaneX;
  }

  // Player hover animation
  player.position.y = Math.sin(state.elapsedTime * 3) * 0.05;
  // Slight tilt when moving
  player.rotation.z = THREE.MathUtils.lerp(player.rotation.z, -dx * 0.15, 5 * dt);

  // -- Difficulty --
  const diff = getDifficulty();
  const rockSpeed = BASE_ROCK_SPEED * diff.speedMultiplier;
  const spawnInterval = BASE_SPAWN_INTERVAL * diff.spawnMultiplier;

  // -- Spawn rocks --
  state.rockSpawnTimer += dt;
  if (state.rockSpawnTimer >= spawnInterval) {
    state.rockSpawnTimer = 0;
    for (let i = 0; i < diff.multiSpawn; i++) {
      spawnRock();
    }
  }

  // -- Spawn powerups --
  state.powerupSpawnTimer -= dt;
  if (state.powerupSpawnTimer <= 0) {
    spawnPowerup();
    state.powerupSpawnTimer = randomRange(POWERUP_SPAWN_MIN, POWERUP_SPAWN_MAX);
  }

  // -- Move rocks --
  for (const rock of state.rocks) {
    rock.position.z += rockSpeed * dt;
    rock.rotation.x += rock.userData.rotSpeed * dt;
    rock.rotation.y += rock.userData.rotSpeed * 0.7 * dt;
  }

  // -- Move powerups --
  for (const pu of state.powerups) {
    pu.position.z += rockSpeed * dt;
    pu.rotation.y += 2 * dt;
    // Bobbing
    pu.position.y = 1 + Math.sin(state.elapsedTime * 4 + pu.position.z) * 0.3;
  }

  // -- Invincibility timer --
  if (state.invincible) {
    state.invincibleTimer -= dt;
    playerGlow.intensity = 2 + Math.sin(state.elapsedTime * 10) * 1;

    if (state.invincibleTimer <= 0) {
      state.invincible = false;
      playerGlow.intensity = 0;
      invincibleIndicator.classList.add('hidden');
    }
  }

  // -- Damage cooldown --
  if (state.damageCooldown > 0) {
    state.damageCooldown -= dt;
  }

  // -- Collisions --
  checkCollisions();

  // -- Update HUD --
  updateScore();
  updateDifficulty();
}

// ============================================
// Start
// ============================================
requestAnimationFrame(gameLoop);
