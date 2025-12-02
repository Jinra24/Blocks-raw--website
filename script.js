// BLOCKS RAW — Raw Blocks Version
const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");
const nextCanvas = document.getElementById("next-canvas");
const nextCtx = nextCanvas ? nextCanvas.getContext("2d") : null;
const holdCanvas = document.getElementById("hold-canvas");
const holdCtx = holdCanvas ? holdCanvas.getContext("2d") : null;

const scoreEl = document.getElementById("score");
const levelEl = document.getElementById("level");
const canvasSizeEl = document.getElementById("canvas-size");
const pauseBtn = document.getElementById("pause-btn");
const restartBtn = document.getElementById("restart-btn");
const gameOverModal = document.getElementById("game-over-modal");
const retryBtn = document.getElementById("retry-btn");
const finalScoreEl = document.getElementById("final-score");
const finalLevelEl = document.getElementById("final-level");
const finalHighEl = document.getElementById("final-highscore");
const topoutEl = document.getElementById("topout-msg");
const newHighBadge = document.getElementById("new-high");

const holdReleaseBtn = document.getElementById('hold-release-btn');
const holdUsesEl = document.getElementById('hold-uses');

// Hold usage: allow hold action only a fixed number of times per game
let holdUses = 3;

// Menu elements
const menuToggle = document.getElementById('menu-toggle');
const menuDropdown = document.getElementById('menu-dropdown');
const menuResume = document.getElementById('menu-resume');
const menuReplay = document.getElementById('menu-replay');
const menuQuit = document.getElementById('menu-quit');
const sfxRange = document.getElementById('sfx-range');
const sfxValue = document.getElementById('sfx-value');

// Main menu elements
const mainMenu = document.getElementById('main-menu');
const playBtn = document.getElementById('play-btn');
const mainSfxRange = document.getElementById('main-sfx-range');
const mainSfxValue = document.getElementById('main-sfx-value');
const exitBtn = document.getElementById('exit-btn');


// Game state
let gameStarted = false;

// SFX volume (0..1) persisted
let sfxVolume = 1;
try {
	const sv = parseFloat(localStorage.getItem('tetris-sfx-volume'));
	if (!isNaN(sv)) sfxVolume = Math.max(0, Math.min(1, sv));
} catch (e) {}

// Apply initial UI if present
if (sfxRange) { sfxRange.value = Math.round(sfxVolume * 100); }
if (sfxValue) { sfxValue.textContent = Math.round(sfxVolume * 100) + '%'; }
if (mainSfxRange) { mainSfxRange.value = Math.round(sfxVolume * 100); }
if (mainSfxValue) { mainSfxValue.textContent = Math.round(sfxVolume * 100) + '%'; }

const TILE = 20;
const COLS = 10;
const ROWS = 20;

function adjustCanvasForDPR() {
	const ratio = window.devicePixelRatio || 1;
	// Set CSS (logical) size so layout remains consistent
	canvas.style.width = (COLS * TILE) + 'px';
	canvas.style.height = (ROWS * TILE) + 'px';
	// Backing store size scaled by DPR for crisp rendering
	canvas.width = Math.round(COLS * TILE * ratio);
	canvas.height = Math.round(ROWS * TILE * ratio);
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

	if (nextCanvas && nextCtx) {
		// If a preview canvas exists, scale it similarly (4x2 tiles assumed)
		nextCanvas.style.width = (4 * TILE) + 'px';
		nextCanvas.style.height = (2 * TILE) + 'px';
		nextCanvas.width = Math.round(4 * TILE * ratio);
		nextCanvas.height = Math.round(2 * TILE * ratio);
		nextCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
	}
	
	if (holdCanvas && holdCtx) {
		holdCanvas.style.width = (4 * TILE) + 'px';
		holdCanvas.style.height = (2 * TILE) + 'px';
		holdCanvas.width = Math.round(4 * TILE * ratio);
		holdCanvas.height = Math.round(2 * TILE * ratio);
		holdCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
	}
}

// Initialize sizing now and whenever the window resizes / device pixel ratio changes
window.addEventListener('resize', adjustCanvasForDPR);
adjustCanvasForDPR();


let grid;
let score = 0;
let level = 1;
let lines = 0;
let dropInterval = 1000;
let lastTime = 0;
let dropCounter = 0;
let paused = false;
let gameOverFlag = false;

// Hold piece + flags
let holdPiece = null;
let canHold = true;

// DAS (delayed auto-shift)
const DAS = {
	left: false,
	right: false,
	delay: 150, // ms before repeat
	repeat: 50,
	timeoutId: null,
	intervalId: null
};

// WebAudio for simple SFX
let audioCtx = null;
function ensureAudio() {
	if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
}
function playSound(type) {
	try {
		ensureAudio();
		const o = audioCtx.createOscillator();
		const g = audioCtx.createGain();
		o.connect(g);
		g.connect(audioCtx.destination);
		g.gain.value = 0.0001;
		const now = audioCtx.currentTime;
		let freq = 440;
		let dur = 0.06;
		if (type === 'rotate') { freq = 800; dur = 0.04; o.type = 'sine'; }
		else if (type === 'drop') { freq = 600; dur = 0.02; o.type = 'sine'; }
		else if (type === 'line') {
			// Lightning effect: rapid upward frequency sweep
			o.type = 'triangle';
			g.gain.setValueAtTime(0.18 * sfxVolume, now);
			o.frequency.setValueAtTime(200, now);
			o.frequency.exponentialRampToValueAtTime(2800, now + 0.08);
			g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
			o.start(now);
			o.stop(now + 0.12);
			return;
		}
		else if (type === 'gameover') {
			// Deep descending sweep for game over
			o.type = 'sine';
			g.gain.setValueAtTime(0.18 * sfxVolume, now);
			o.frequency.setValueAtTime(800, now);
			o.frequency.exponentialRampToValueAtTime(100, now + 0.6);
			g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
			o.start(now);
			o.stop(now + 0.65);
			return;
		}
		else if (type === 'lock') { freq = 480; dur = 0.08; o.type = 'square'; }
		else if (type === 'high') {
			// special high-score arpeggio: schedule two tones quickly
			o.type = 'triangle';
			g.gain.setValueAtTime(0.12 * sfxVolume, now);
			o.frequency.setValueAtTime(1100, now);
			o.start(now);
			o.frequency.linearRampToValueAtTime(1600, now + 0.09);
			g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
			o.stop(now + 0.2);
			return;
		} else { o.type = 'sine'; }
		o.frequency.setValueAtTime(freq, now);
		g.gain.setValueAtTime(0.15 * sfxVolume, now);
		g.gain.exponentialRampToValueAtTime(0.001, now + dur);
		o.start(now);
		o.stop(now + dur + 0.02);
	} catch (e) { /* autoplay/context might be blocked; ignore */ }
}


// Neon block colors
const COLORS = {
I: "#00faff",
O: "#00ffb0",
T: "#00aaff",
S: "#00ffc8",
Z: "#00ffd5",
L: "#00f6ff",
J: "#00e0ff"
};


const SHAPES = {
I: [[1,1,1,1]],
O: [[1,1],[1,1]],
S: [[0,1,1],[1,1,0]],
Z: [[1,1,0],[0,1,1]],
T: [[1,1,1],[0,1,0]],
L: [[1,1,1],[1,0,0]],
J: [[1,1,1],[0,0,1]]
};


const keys = Object.keys(SHAPES);
let nextPiece = randomPiece();
let player;


function randomPiece(){
const k = keys[Math.floor(Math.random()*keys.length)];
return { shape: SHAPES[k].map(r => r.slice()), color: COLORS[k], key: k };
}


function resetPlayer(){
	player = nextPiece;
	nextPiece = randomPiece();
	drawNextPreview();
	player.pos = { x: 3, y: -2 };
	if (!player.key) player.key = keys[0]; // ensure key is set
	canHold = true; // allow hold after new piece spawns
	drawHoldPreview();
	if (collide(player.shape)) gameOver();
}

function updateHoldUsesUI(){
  if (holdUsesEl) holdUsesEl.textContent = `Uses: ${holdUses}`;
}

// initialize UI
updateHoldUsesUI();

function createGrid(){ return Array.from({length: ROWS},()=>Array(COLS).fill(0)); }

// --- Game functions ---
function collide(shape, pos) {
	if (!pos) pos = player.pos;
	for (let y = 0; y < shape.length; y++) {
		for (let x = 0; x < shape[y].length; x++) {
			if (!shape[y][x]) continue;
			const gx = x + pos.x;
			const gy = y + pos.y;
			if (gx < 0 || gx >= COLS) return true;
			if (gy >= ROWS) return true;
			if (gy >= 0 && grid[gy][gx]) return true;
		}
	}
	return false;
}

// Rotate a rectangular matrix safely and return a new matrix
function rotateMatrix(matrix, dir = 1) {
	const h = matrix.length;
	const w = matrix[0].length;
	// result will be w x h
	const res = Array.from({ length: w }, () => Array(h).fill(0));
	if (dir > 0) {
		// clockwise: res[y][x] = matrix[h-1-x][y]
		for (let y = 0; y < w; y++) {
			for (let x = 0; x < h; x++) {
				res[y][x] = matrix[h - 1 - x][y] || 0;
			}
		}
	} else {
		// counter-clockwise: res[y][x] = matrix[x][w-1-y]
		for (let y = 0; y < w; y++) {
			for (let x = 0; x < h; x++) {
				res[y][x] = matrix[x][w - 1 - y] || 0;
			}
		}
	}
	return res;
}

function rotatePlayer(dir) {
	const cloned = rotateMatrix(player.shape, dir);
	const pos = { ...player.pos };
	const kicks = [0, 1, -1, 2, -2];
	for (let k of kicks) {
		const testPos = { x: pos.x + k, y: pos.y };
		if (!collide(cloned, testPos)) {
			player.shape = cloned;
			player.pos = testPos;
			playSound('rotate');
			return;
		}
	}
}

function merge() {
	let topOut = false;
 	for (let y = 0; y < player.shape.length; y++) {
		for (let x = 0; x < player.shape[y].length; x++) {
			if (!player.shape[y][x]) continue;
			const gx = player.pos.x + x;
			const gy = player.pos.y + y;
			// If any block would land above the visible field, that's a top-out
			if (gy < 0) topOut = true;
			if (gy >= 0 && gy < ROWS && gx >= 0 && gx < COLS) grid[gy][gx] = player.color;
		}
	}
	// Play lock sound if not top-out
	if (!topOut) playSound('lock');
	if (topOut) {
		// Immediately end the game if a piece locks above the top
		gameOver('topout');
	}
}

function clearLines() {
	let cleared = 0;
	outer: for (let y = ROWS - 1; y >= 0; y--) {
		for (let x = 0; x < COLS; x++) {
			if (!grid[y][x]) continue outer;
		}
		// row is full
		const row = grid.splice(y, 1)[0];
		grid.unshift(Array(COLS).fill(0));
		cleared++;
		y++; // check same row index again after shifting
	}
	if (cleared > 0) {
		lines += cleared;
		score += [0, 40, 100, 300, 1200][cleared] * level;
		const prevLevel = level;
		level = Math.floor(lines / 10) + 1;
		// Make drop speed increase more noticeable each level using exponential decay
		// Cap the minimum interval so the game remains playable.
		dropInterval = Math.max(80, Math.round(1000 * Math.pow(0.85, level - 1)));
		// If we've leveled up, reset the drop counter so the new speed takes effect immediately
		if (level > prevLevel) dropCounter = 0;
		updateHUD();
		playSound('line');
	}
}

function updateHUD() {
	scoreEl.textContent = `Score: ${score}`;
	levelEl.textContent = `Level: ${level}`;
	if (canvasSizeEl) canvasSizeEl.textContent = `${COLS * TILE}x${ROWS * TILE}`;
	const linesEl = document.getElementById('lines');
	if (linesEl) linesEl.textContent = `Lines: ${lines}`;
}

function drawCell(x, y, color) {
	ctx.fillStyle = color || 'rgba(255,255,255,0.02)';
	ctx.fillRect(x * TILE, y * TILE, TILE - 1, TILE - 1);
}

function draw() {
	// clear
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	// background grid
	for (let y = 0; y < ROWS; y++) {
		for (let x = 0; x < COLS; x++) {
			if (grid[y][x]) drawCell(x, y, grid[y][x]);
			else drawCell(x, y, 'rgba(255,255,255,0.02)');
		}
	}
	// draw ghost piece (where current piece would land)
	if (player) {
		const ghostY = getGhostY();
		for (let y = 0; y < player.shape.length; y++) {
			for (let x = 0; x < player.shape[y].length; x++) {
				if (!player.shape[y][x]) continue;
				const gx = player.pos.x + x;
				const gy = ghostY + y;
				if (gy >= 0) drawGhostCell(gx, gy, player.color);
			}
		}
	}
	// draw player
	if (player) {
		for (let y = 0; y < player.shape.length; y++) {
			for (let x = 0; x < player.shape[y].length; x++) {
				if (!player.shape[y][x]) continue;
				const px = player.pos.x + x;
				const py = player.pos.y + y;
				if (py >= 0) drawCell(px, py, player.color);
			}
		}
	}
}

function drawNextPreview() {
	if (!nextCtx || !nextCanvas) return;
	nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
	const shape = nextPiece.shape;
	const w = shape[0].length;
	const h = shape.length;
	const offsetX = Math.floor((4 - w) / 2);
	const offsetY = Math.floor((2 - h) / 2);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (!shape[y][x]) continue;
			nextCtx.fillStyle = nextPiece.color;
			nextCtx.fillRect((x + offsetX) * TILE, (y + offsetY) * TILE, TILE - 1, TILE - 1);
		}
	}
}

function drawHoldPreview() {
	if (!holdCtx || !holdCanvas) return;
	holdCtx.clearRect(0, 0, holdCanvas.width, holdCanvas.height);
	if (!holdPiece) return;
	const shape = holdPiece.shape;
	const w = shape[0].length;
	const h = shape.length;
	const offsetX = Math.floor((4 - w) / 2);
	const offsetY = Math.floor((2 - h) / 2);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (!shape[y][x]) continue;
			holdCtx.fillStyle = holdPiece.color;
			holdCtx.fillRect((x + offsetX) * TILE, (y + offsetY) * TILE, TILE - 1, TILE - 1);
		}
	}
}

function holdSwap() {
	// If no uses left: allow a final 'release' if there is a held piece (place it into play and clear hold)
	if (holdUses <= 0) {
		if (!holdPiece) {
			if (holdCanvas) {
				holdCanvas.classList.add('flash');
				setTimeout(()=> holdCanvas.classList.remove('flash'), 320);
			}
			return;
		}
		// Final release: move held piece into play and clear hold without consuming uses
		player.shape = holdPiece.shape.map(r => r.slice());
		player.color = holdPiece.color;
		holdPiece = null;
		player.pos = { x: 3, y: -2 };
		canHold = false;
		drawHoldPreview();
		if (collide(player.shape)) gameOver();
		return;
	}
	if (!canHold) return;
	if (!holdPiece) {
		// move current piece into hold (consumes one hold use)
		holdPiece = { shape: player.shape.map(r => r.slice()), color: player.color, key: player.key };
		nextPiece = randomPiece();
		holdUses = Math.max(0, holdUses - 1);
		updateHoldUsesUI();
		resetPlayer();
	} else {
		// swap
		const old = { shape: player.shape.map(r => r.slice()), color: player.color, key: player.key };
		player.shape = holdPiece.shape.map(r => r.slice());
		player.color = holdPiece.color;
		holdPiece = old;
		// swapping places means the current piece was moved into hold -> consume a use
		holdUses = Math.max(0, holdUses - 1);
		updateHoldUsesUI();
		player.pos = { x: 3, y: -2 };
		if (collide(player.shape)) gameOver();
	}
	canHold = false;
	drawHoldPreview();
}

// Wire RELEASE button to perform hold swap (unhold)
if (holdReleaseBtn) {
	holdReleaseBtn.addEventListener('click', (ev) => {
		ev.preventDefault();
		// If there's no held piece and player exists, act like hold (move current to hold)
		if (!holdPiece && player) {
			holdSwap();
			return;
		}
		// If there's a held piece, attempt to swap it into play now (respecting canHold)
		// If canHold is false, we still allow a manual release as an explicit user action
		if (holdPiece) {
			// If no uses left: perform a final release (clear held piece into play) instead of stashing
			if (holdUses <= 0) {
				player.shape = holdPiece.shape.map(r => r.slice());
				player.color = holdPiece.color;
				holdPiece = null;
				player.pos = { x: 3, y: -2 };
				canHold = false;
				drawHoldPreview();
				if (collide(player.shape)) gameOver();
				return;
			}
			// Force the swap even if canHold is false (explicit release)
			const tmp = { shape: player.shape.map(r => r.slice()), color: player.color, key: player.key };
			player.shape = holdPiece.shape.map(r => r.slice());
			player.color = holdPiece.color;
			holdPiece = tmp;
			// Current piece was moved into hold -> consume a use
			holdUses = Math.max(0, holdUses - 1);
			updateHoldUsesUI();
			player.pos = { x: 3, y: -2 };
			canHold = false;
			drawHoldPreview();
			// If the swap causes an immediate collision, that's a top-out
			if (collide(player.shape)) gameOver();
		}
	});
}

function getGhostY() {
	if (!player) return 0;
	let testPos = { x: player.pos.x, y: player.pos.y };
	while (!collide(player.shape, { x: testPos.x, y: testPos.y + 1 })) {
		testPos.y++;
	}
	return testPos.y;
}

function drawGhostCell(x, y, color) {
	ctx.fillStyle = color ? color.replace('#', 'rgba(') : 'rgba(255,255,255,0.06)';
	// convert hex to rgba if possible
	if (color && color.startsWith('#')) {
		const r = parseInt(color.substr(1,2),16);
		const g = parseInt(color.substr(3,2),16);
		const b = parseInt(color.substr(5,2),16);
		ctx.fillStyle = `rgba(${r},${g},${b},0.12)`;
	} else {
		ctx.fillStyle = 'rgba(255,255,255,0.06)';
	}
	ctx.fillRect(x * TILE, y * TILE, TILE - 1, TILE - 1);
}

function startDAS(dir) {
	// immediate move
	move(dir);
	// clear any existing timers
	clearTimeout(DAS.timeoutId);
	clearInterval(DAS.intervalId);
	DAS.timeoutId = setTimeout(() => {
		DAS.intervalId = setInterval(() => move(dir), DAS.repeat);
	}, DAS.delay);
}

function stopDAS() {
	if (DAS.timeoutId) clearTimeout(DAS.timeoutId);
	if (DAS.intervalId) clearInterval(DAS.intervalId);
	DAS.timeoutId = null;
	DAS.intervalId = null;
}

function drop() {
	player.pos.y++;
	if (collide(player.shape)) {
		player.pos.y--;
		merge();
		clearLines();
		canHold = true; // allow hold after lock
		resetPlayer();
		playSound('drop');
	}
	dropCounter = 0;
}

function hardDrop() {
	while (!collide(player.shape)) player.pos.y++;
	player.pos.y--;
	merge();
	clearLines();
	canHold = true;
	resetPlayer();
	dropCounter = 0;
	playSound('drop');
}

function move(offset) {
	player.pos.x += offset;
	if (collide(player.shape)) player.pos.x -= offset;
}

function gameOver(reason) {
	gameOverFlag = true;
	paused = true;
	playSound('gameover');

	// Update high score in localStorage
	let isNewHigh = false;
	try {
		const key = 'tetris-highscore';
		const prev = parseInt(localStorage.getItem(key)) || 0;
		if (score > prev) {
			localStorage.setItem(key, String(score));
			isNewHigh = true;
		}
		const currentHigh = Math.max(prev, score);
		if (finalHighEl) finalHighEl.textContent = currentHigh;
	} catch (e) { /* ignore storage errors */ }

	// Show modal with final stats (animate)
	if (finalScoreEl) finalScoreEl.textContent = score;
	if (finalLevelEl) finalLevelEl.textContent = level;
	if (gameOverModal) {
		gameOverModal.classList.remove('hidden');
		// allow CSS to pick up change then add show
		requestAnimationFrame(() => gameOverModal.classList.add('show'));
	}

	// If top-out, briefly show TOP OUT banner
	if (reason === 'topout' && topoutEl) {
		topoutEl.classList.remove('hidden');
		// allow CSS frame then show
		requestAnimationFrame(() => topoutEl.classList.add('show'));
		setTimeout(() => {
			topoutEl.classList.remove('show');
			topoutEl.classList.add('hidden');
		}, 1800);
	}

	// If new high score, show badge and play high sound
	if (isNewHigh) {
		if (newHighBadge) {
			newHighBadge.classList.remove('hidden');
			requestAnimationFrame(() => newHighBadge.classList.add('show'));
		}
		playSound('high');
	} else if (newHighBadge) {
		newHighBadge.classList.remove('show');
		newHighBadge.classList.add('hidden');
	}
}

function restart() {
	grid = createGrid();
	score = 0; level = 1; lines = 0;
	dropInterval = 1000; gameOverFlag = false; paused = false;
	gameStarted = true;
	nextPiece = randomPiece();
	resetPlayer();
	// reset hold uses on restart
	holdUses = 3;
	updateHoldUsesUI();
	updateHUD();
	if (gameOverModal) {
		// animate hide
		gameOverModal.classList.remove('show');
		setTimeout(() => gameOverModal.classList.add('hidden'), 260);
	}
	// hide new-high badge if visible
	if (newHighBadge) {
		newHighBadge.classList.remove('show');
		newHighBadge.classList.add('hidden');
	}
	// hide main menu if visible
	if (mainMenu) {
		mainMenu.classList.remove('show');
		mainMenu.classList.add('hidden');
	}
}

// --- Input ---
// Menu behavior: pause when menu opens, auto-resume on close unless already paused
let wasGamePausedBeforeMenu = false;
function openMenu() {
	if (menuDropdown && !gameOverFlag) {
		wasGamePausedBeforeMenu = paused; // track pre-menu state
		menuDropdown.classList.remove('hidden');
		menuDropdown.classList.add('show');
		menuToggle && menuToggle.setAttribute('aria-expanded','true');
		// pause game when menu opens (if not already)
		if (!paused) {
			paused = true;
			pauseBtn && (pauseBtn.textContent = 'Resume');
		}
	}
}
function closeMenu() {
	if (menuDropdown) {
		menuDropdown.classList.add('hidden');
		menuDropdown.classList.remove('show');
		menuToggle && menuToggle.setAttribute('aria-expanded','false');
		// Auto-resume if game was playing before menu opened
		if (!wasGamePausedBeforeMenu && paused && !gameOverFlag) {
			paused = false;
			pauseBtn && (pauseBtn.textContent = 'Pause');
		}
	}
}
if (menuToggle) {
	menuToggle.addEventListener('click', (ev)=>{
		ev.stopPropagation();
		if (menuDropdown && !menuDropdown.classList.contains('hidden')) closeMenu();
		else openMenu();
	});
}
if (menuResume) {
	menuResume.addEventListener('click', ()=>{
		paused = false;
		pauseBtn && (pauseBtn.textContent = 'Pause');
		closeMenu();
	});
}
if (menuReplay) {
	menuReplay.addEventListener('click', ()=>{
		restart();
		closeMenu();
	});
}
if (menuQuit) {
	menuQuit.addEventListener('click', ()=>{
		// Show the home screen/main menu
		if (mainMenu) {
			mainMenu.classList.remove('hidden');
			mainMenu.classList.add('show');
		}
		// stop the game loop actions
		paused = true;
		gameStarted = false;
		// close the dropdown
		closeMenu();
		pauseBtn && (pauseBtn.textContent = 'Pause');
	});
}
if (sfxRange) {
	sfxRange.addEventListener('input', (ev)=>{
		sfxVolume = Math.max(0, Math.min(1, parseInt(ev.target.value,10)/100));
		if (sfxValue) sfxValue.textContent = Math.round(sfxVolume*100) + '%';
		try { localStorage.setItem('tetris-sfx-volume', String(sfxVolume)); } catch(e){}
	});
}
// Click outside closes menu
document.addEventListener('click', (ev)=>{
	if (menuDropdown && !menuDropdown.classList.contains('hidden')) {
		if (!menuDropdown.contains(ev.target) && ev.target !== menuToggle) {
			closeMenu();
		}
	}
});
// Esc key to toggle menu
document.addEventListener('keydown', (ev)=>{
	if (ev.key === 'Escape') {
		if (menuDropdown && !menuDropdown.classList.contains('hidden')) {
			closeMenu();
		} else if (!gameOverFlag) {
			openMenu();
		}
	}
});
// Track key state for DAS
const keyState = { ArrowLeft:false, ArrowRight:false };

document.addEventListener('keydown', (e) => {
	// Prevent default browser behavior for game keys (space/arrow keys)
	if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," ","Space","Shift"].includes(e.key) || e.code === 'Space') {
		e.preventDefault();
	}
	if (gameOverFlag) return;
	if (!gameStarted || !player) return; // defensive: ignore input if game hasn't started or no active player
	if (e.key === 'ArrowLeft') {
		if (!keyState.ArrowLeft) {
			keyState.ArrowLeft = true;
			startDAS(-1);
		}
	} else if (e.key === 'ArrowRight') {
		if (!keyState.ArrowRight) {
			keyState.ArrowRight = true;
			startDAS(1);
		}
	} else if (e.key === 'ArrowDown') {
		drop();
	} else if (e.key === 'ArrowUp') {
		rotatePlayer(1);
	} else if (e.code === 'Space') {
		hardDrop();
	} else if (e.key.toLowerCase() === 'p') {
		paused = !paused;
		pauseBtn.textContent = paused ? 'Resume' : 'Pause';
	} else if (e.key.toLowerCase() === 'r') {
		restart();
	} else if (e.key.toLowerCase() === 'c' || e.key === 'Shift') {
		holdSwap();
	}
	draw();
});

document.addEventListener('keyup', (e) => {
	if (e.key === 'ArrowLeft') {
		keyState.ArrowLeft = false;
		stopDAS();
	} else if (e.key === 'ArrowRight') {
		keyState.ArrowRight = false;
		stopDAS();
	}
});

pauseBtn.addEventListener('click', () => { paused = !paused; pauseBtn.textContent = paused ? 'Resume' : 'Pause'; });
restartBtn.addEventListener('click', () => { restart(); });
retryBtn.addEventListener('click', () => { restart(); });

// Main menu button
if (playBtn) {
	// Animate the large logo into the play button, then start the game
	function startGameAfterMenu() {
		if (mainMenu) {
			mainMenu.classList.remove('show');
			mainMenu.classList.add('hidden');
		}
		// Ensure full initialization so pieces will fall
		if (!grid) grid = createGrid();
		resetPlayer();
		// reset hold uses on new game start
		holdUses = 3;
		updateHoldUsesUI();
		updateHUD();
		gameStarted = true;
		paused = false;
		gameOverFlag = false;
		dropCounter = 0;
		lastTime = performance.now();
		pauseBtn && (pauseBtn.textContent = 'Pause');
	}

	function animateLogoToPlay() {
		const title = mainMenu ? mainMenu.querySelector('h1') : null;
		if (!title || !playBtn) { startGameAfterMenu(); return; }
		// prevent double activation
		playBtn.disabled = true;
		const titleRect = title.getBoundingClientRect();
		const playRect = playBtn.getBoundingClientRect();

		const clone = title.cloneNode(true);
		clone.style.position = 'fixed';
		clone.style.left = titleRect.left + 'px';
		clone.style.top = titleRect.top + 'px';
		clone.style.width = titleRect.width + 'px';
		clone.style.height = titleRect.height + 'px';
		clone.style.margin = '0';
		clone.style.zIndex = 10000;
		clone.style.pointerEvents = 'none';
		clone.style.transformOrigin = 'center center';
		clone.style.transition = 'transform 520ms cubic-bezier(.2,.8,.2,1), opacity 420ms ease';
		clone.style.color = getComputedStyle(title).color || 'var(--accent)';
		clone.style.textAlign = 'center';
		document.body.appendChild(clone);

		const dx = (playRect.left + playRect.width / 2) - (titleRect.left + titleRect.width / 2);
		const dy = (playRect.top + playRect.height / 2) - (titleRect.top + titleRect.height / 2);
		const scale = (playRect.width / titleRect.width) * 0.9;
		requestAnimationFrame(() => {
			clone.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
			clone.style.opacity = '0.95';
			// small pulse on play button
			playBtn.animate([
				{ transform: 'scale(1)' },
				{ transform: 'scale(1.14)' },
				{ transform: 'scale(1)' }
			], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });
		});

		setTimeout(() => { clone.style.opacity = '0'; }, 420);
		setTimeout(() => {
			if (clone && clone.parentNode) clone.parentNode.removeChild(clone);
			startGameAfterMenu();
			playBtn.disabled = false;
		}, 560);
	}

	playBtn.addEventListener('click', (ev) => {
		ev.preventDefault();
		animateLogoToPlay();
	});
}

// Home screen Exit button behavior
if (exitBtn) {
	exitBtn.addEventListener('click', (ev) => {
		ev.preventDefault();
		// Try to close the window; if blocked, navigate away to about:blank
		try {
			window.close();
			// Some browsers won't close windows not opened via script — fallback
			setTimeout(() => { if (!window.closed) window.location.href = 'about:blank'; }, 300);
		} catch (e) {
			window.location.href = 'about:blank';
		}
	});
}

// settings modal removed — main menu provides volume control

// Sync SFX volume between main menu and pause menu
if (mainSfxRange) {
	mainSfxRange.addEventListener('input', (ev) => {
		sfxVolume = Math.max(0, Math.min(1, parseInt(ev.target.value, 10) / 100));
		if (mainSfxValue) mainSfxValue.textContent = Math.round(sfxVolume * 100) + '%';
		// Sync to pause menu
		if (sfxRange) sfxRange.value = Math.round(sfxVolume * 100);
		if (sfxValue) sfxValue.textContent = Math.round(sfxVolume * 100) + '%';
		try { localStorage.setItem('tetris-sfx-volume', String(sfxVolume)); } catch (e) { }
	});
}

// Play from header: reuse the main menu play behavior for consistency
// header play/settings handlers removed — use main menu controls

// --- Main loop ---
function update(time = 0) {
	try {
		const delta = time - lastTime;
		lastTime = time;
		// Only advance drops when the game has been started and not paused/over
		if (gameStarted && !paused && !gameOverFlag) {
			dropCounter += delta;
			if (dropCounter > dropInterval) {
				// defensive: ensure player exists before dropping
				if (player) drop();
				else dropCounter = 0;
			}
		}
		// drawing may throw if ctx is invalid; catch to avoid stopping RAF
		try { draw(); } catch (err) { console.error('Draw error', err); }
	} catch (err) {
		console.error('Update loop error', err);
	} finally {
		requestAnimationFrame(update);
	}
}

// Start
// Initialize grid but don't start game loop until Play is clicked
// grid = createGrid();
// resetPlayer();
// updateHUD();
requestAnimationFrame(update);
