
// ─── Canvas setup ───────────────────────────────────────────────────────────
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
let W = canvas.width = window.innerWidth;
let H = canvas.height = window.innerHeight;

window.addEventListener('resize', () => {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
  GROUND_Y = H * 0.72;
});

// ─── Game constants ──────────────────────────────────────────────────────────
let GROUND_Y = H * 0.72;
const GRAVITY = 0.55;
const JUMP_FORCE = -13.5;
const INITIAL_SPEED = 5;
const MAX_SPEED = 14;
const SPEED_STEP = 0.18;

// ─── Audio (Web Audio API) ───────────────────────────────────────────────────
let audioCtx = null;
function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function playTone(freq, type, duration, volume=0.2, detune=0) {
  try {
    const ac = getAudio();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.connect(gain); gain.connect(ac.destination);
    osc.type = type; osc.frequency.value = freq;
    osc.detune.value = detune;
    gain.gain.setValueAtTime(volume, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
    osc.start(); osc.stop(ac.currentTime + duration);
  } catch(e){}
}
function sfxJump()   { playTone(600,'sine',0.12,0.15); playTone(800,'sine',0.08,0.08); }
function sfxCollect(){ playTone(880,'sine',0.1,0.2); playTone(1100,'sine',0.08,0.15,200); }
function sfxFish()   { playTone(660,'sine',0.1,0.2); playTone(990,'sine',0.1,0.18); playTone(1320,'sine',0.08,0.12); }
function sfxHit()    { playTone(220,'sawtooth',0.25,0.3); playTone(180,'sawtooth',0.2,0.2,-50); }
function sfxCombo()  { [880,1100,1320].forEach((f,i)=>setTimeout(()=>playTone(f,'sine',0.12,0.18),i*60)); }
function sfxPowerup(){ [440,660,880,1100].forEach((f,i)=>setTimeout(()=>playTone(f,'sine',0.1,0.15),i*50)); }
function sfxGameOver(){ [440,330,220,165].forEach((f,i)=>setTimeout(()=>playTone(f,'sawtooth',0.3,0.25),i*100)); }

// ─── State ───────────────────────────────────────────────────────────────────
let state = 'menu'; // menu | playing | dead
let score = 0, lives = 3, combo = 0, highScore = +localStorage.getItem('purrfect_hs')||0;
let gameSpeed = INITIAL_SPEED, frameCount = 0;
let shakeX = 0, shakeY = 0, shakeMag = 0;
let powerups = { magnet: 0, shield: 0, boost: 0 };
let particles = [], floaters = [], collectibles = [], obstacles = [];
let clouds = [], bgStars = [];

// ─── Player ──────────────────────────────────────────────────────────────────
const player = {
  x: 0, y: 0,
  vy: 0, vx: 0,
  w: 52, h: 52,
  onGround: false,
  jumpsLeft: 2,
  frame: 0, frameTimer: 0,
  state: 'run', // run | jump | fall | hurt
  hurtTimer: 0,
  invincible: 0,
  tailWag: 0,
};

// ─── Rooftop tiles ───────────────────────────────────────────────────────────
let platforms = [];

function initPlatforms() {
  platforms = [];
  for (let x = -200; x < W + 400; x += 120) {
    platforms.push({ x, y: GROUND_Y, w: 130, h: 30, type: 'tile' });
  }
}

function spawnPlatform(x) {
  platforms.push({ x, y: GROUND_Y, w: 120 + Math.random()*40, h: 30, type: 'tile' });
}

// ─── Parallax BG layers ──────────────────────────────────────────────────────
function initBG() {
  bgStars = Array.from({length:80}, () => ({
    x: Math.random()*W, y: Math.random()*H*0.65,
    r: Math.random()*1.5+0.3, twinkle: Math.random()*Math.PI*2
  }));
  clouds = Array.from({length:6}, (_, i) => ({
    x: (i/6)*W + Math.random()*200, y: 40 + Math.random()*120,
    scale: 0.6 + Math.random()*0.8, speed: 0.3 + Math.random()*0.4,
    opacity: 0.15 + Math.random()*0.25
  }));
}

// ─── Particle system ─────────────────────────────────────────────────────────
function spawnParticles(x, y, color, count=8, spread=3) {
  for (let i=0; i<count; i++) {
    particles.push({
      x, y,
      vx: (Math.random()-0.5)*spread*2,
      vy: (Math.random()-1.2)*spread,
      life: 1, decay: 0.04+Math.random()*0.03,
      r: 3+Math.random()*4,
      color
    });
  }
}

function spawnFloater(x, y, text) {
  floaters.push({ x, y, text, life: 1, vy: -1.5 });
}

// ─── Collectible spawner ──────────────────────────────────────────────────────
function spawnCollectible(x) {
  const roll = Math.random();
  let type;
  if (roll < 0.45) type = 'yarn';
  else if (roll < 0.72) type = 'fish';
  else if (roll < 0.82) type = 'magnet';
  else if (roll < 0.90) type = 'shield';
  else type = 'boost';
  
  const yOffset = type === 'yarn' || type === 'fish' ? -(30 + Math.random()*50) : -40;
  collectibles.push({
    x, y: GROUND_Y + yOffset,
    w: 32, h: 32, type,
    bob: Math.random()*Math.PI*2,
    collected: false
  });
}

function spawnObstacle(x) {
  obstacles.push({
    x, y: GROUND_Y - 46,
    w: 40, h: 46, type: 'dog',
    frame: 0, frameTimer: 0,
    barked: false
  });
}

// ─── Drawing helpers ─────────────────────────────────────────────────────────
function drawRoundRect(x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.lineTo(x+w-r, y);
  ctx.quadraticCurveTo(x+w, y, x+w, y+r);
  ctx.lineTo(x+w, y+h-r);
  ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
  ctx.lineTo(x+r, y+h);
  ctx.quadraticCurveTo(x, y+h, x, y+h-r);
  ctx.lineTo(x, y+r);
  ctx.quadraticCurveTo(x, y, x+r, y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}

// ─── Draw Cat ─────────────────────────────────────────────────────────────────
function drawCat(x, y, state, frame, hurtTimer, t) {
  ctx.save();
  // y is the bottom of the cat (feet on platform); shift up so drawing origin is at feet
  ctx.translate(x, y - 6);

  const blink = Math.floor(t*1.8)%60 === 0;
  const runBob = state==='run' ? Math.sin(frame*0.8)*3 : 0;
  ctx.translate(0, runBob);

  if (hurtTimer > 0 && Math.floor(hurtTimer*10)%2===0) {
    ctx.globalAlpha = 0.4;
  }

  // Shield aura (centered on body, which is at ~-30 from feet)
  if (powerups.shield > 0) {
    ctx.beginPath();
    ctx.arc(0, -30, 34, 0, Math.PI*2);
    ctx.fillStyle = `rgba(100,200,255,${0.1+Math.sin(t*3)*0.05})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(100,200,255,${0.5+Math.sin(t*3)*0.2})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // All parts are drawn relative to feet (y=0 is bottom of cat)
  // Legs at y ~ -14 to 0, body from y ~ -50 to -14, head at y ~ -70

  // Tail
  const tailWag = Math.sin(t*4)*15;
  ctx.save();
  ctx.translate(-18, -20);
  ctx.rotate((tailWag - 20) * Math.PI/180);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-10, -20, -20, -30, -12, -44);
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#c97ce6';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Legs (animated) — drawn first so body overlaps them
  ctx.fillStyle = '#c490e0';
  if (state==='run') {
    const legA = Math.sin(frame*0.8)*14;
    const legB = Math.sin(frame*0.8+Math.PI)*14;
    ctx.save(); ctx.translate(-10, -16); ctx.rotate(legA*Math.PI/180);
    drawRoundRect(-4,0,8,16,4,ctx.fillStyle); ctx.restore();
    ctx.save(); ctx.translate(10, -16); ctx.rotate(legB*Math.PI/180);
    drawRoundRect(-4,0,8,16,4,ctx.fillStyle); ctx.restore();
    ctx.save(); ctx.translate(-8, -26); ctx.rotate(-legA*Math.PI/180*0.5);
    drawRoundRect(-4,0,8,14,4,ctx.fillStyle); ctx.restore();
    ctx.save(); ctx.translate(8, -26); ctx.rotate(-legB*Math.PI/180*0.5);
    drawRoundRect(-4,0,8,14,4,ctx.fillStyle); ctx.restore();
  } else {
    ctx.save(); ctx.translate(-14, -20); ctx.rotate(-30*Math.PI/180);
    drawRoundRect(-4,0,8,14,4,ctx.fillStyle); ctx.restore();
    ctx.save(); ctx.translate(14, -20); ctx.rotate(30*Math.PI/180);
    drawRoundRect(-4,0,8,14,4,ctx.fillStyle); ctx.restore();
  }

  // Body
  drawRoundRect(-20, -52, 40, 36, 12, '#d4a0f0');
  drawRoundRect(-12, -38, 24, 22, 8, '#f0d4ff');

  // Head
  ctx.fillStyle = '#d4a0f0';
  ctx.beginPath();
  ctx.arc(4, -60, 20, 0, Math.PI*2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#d4a0f0';
  ctx.beginPath(); ctx.moveTo(-10,-76); ctx.lineTo(-18,-90); ctx.lineTo(-2,-78); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(16,-76); ctx.lineTo(22,-90); ctx.lineTo(10,-78); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f5c6ff';
  ctx.beginPath(); ctx.moveTo(-8,-79); ctx.lineTo(-15,-88); ctx.lineTo(-4,-79); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(14,-79); ctx.lineTo(20,-88); ctx.lineTo(12,-79); ctx.closePath(); ctx.fill();

  // Eyes
  if (blink || state==='hurt') {
    ctx.strokeStyle='#333'; ctx.lineWidth=2.5;
    ctx.beginPath(); ctx.moveTo(-2,-62); ctx.lineTo(4,-60); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8,-62); ctx.lineTo(14,-60); ctx.stroke();
  } else {
    ctx.fillStyle='#1a0a2e';
    ctx.beginPath(); ctx.arc(1,-62,5,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(11,-62,5,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#fff';
    ctx.beginPath(); ctx.arc(3,-63.5,2,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(13,-63.5,2,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#1a0a2e';
    ctx.beginPath(); ctx.ellipse(1,-62,2.5,4,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(11,-62,2.5,4,0,0,Math.PI*2); ctx.fill();
  }

  // Nose
  ctx.fillStyle='#ff9eb5';
  ctx.beginPath(); ctx.arc(6,-56,3,0,Math.PI*2); ctx.fill();

  // Whiskers
  ctx.strokeStyle='rgba(255,255,255,0.6)'; ctx.lineWidth=1;
  [[-18,-56,-8,-54],[-18,-54,-8,-55],[26,-56,16,-54],[26,-54,16,-55]].forEach(([x1,y1,x2,y2])=>{
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
  });

  // Boost trail
  if (powerups.boost > 0) {
    for (let i=0; i<3; i++) {
      const bx = -25 - i*12 + Math.random()*4;
      const by = -40 + Math.random()*20;
      ctx.fillStyle = `rgba(255,200,50,${0.6-i*0.15})`;
      ctx.beginPath(); ctx.arc(bx, by, 5-i, 0, Math.PI*2); ctx.fill();
    }
  }

  ctx.restore();
}

// ─── Draw Dog ──────────────────────────────────────────────────────────────
function drawDog(ob, t) {
  ctx.save();
  ctx.translate(ob.x + ob.w/2, ob.y + ob.h);
  const legAngle = Math.sin(t*8)*20;

  ctx.fillStyle = '#c8a26e';
  drawRoundRect(-18,-30,36,28,8,'#c8a26e');

  ctx.save();
  ctx.translate(18,-10);
  ctx.rotate(Math.sin(t*10)*30*Math.PI/180);
  drawRoundRect(-3,-18,6,20,3,'#c8a26e');
  ctx.restore();

  [[-12,-4],[-4,-4],[8,-4],[16,-4]].forEach(([lx],i) => {
    ctx.save();
    ctx.translate(lx, -4);
    ctx.rotate((i%2===0?legAngle:-legAngle)*Math.PI/180);
    drawRoundRect(-3,0,6,16,3,'#b8924e');
    ctx.restore();
  });

  ctx.fillStyle='#c8a26e';
  ctx.beginPath(); ctx.arc(0,-38,18,0,Math.PI*2); ctx.fill();

  ctx.fillStyle='#b8925e';
  ctx.beginPath();
  ctx.moveTo(-14,-46);
  ctx.bezierCurveTo(-24,-50,-26,-30,-14,-24);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(14,-46);
  ctx.bezierCurveTo(24,-50,26,-30,14,-24);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle='#222';
  ctx.beginPath(); ctx.arc(-6,-40,4,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(6,-40,4,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.arc(-5,-41.5,1.5,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(7,-41.5,1.5,0,Math.PI*2); ctx.fill();

  ctx.fillStyle='#333';
  ctx.beginPath(); ctx.arc(0,-35,3,0,Math.PI*2); ctx.fill();

  if (ob.barked) {
    drawRoundRect(14,-56,36,20,5,'rgba(255,255,255,0.9)','rgba(200,200,200,0.8)');
    ctx.fillStyle='#333';
    ctx.font='bold 11px Inter';
    ctx.fillText('Woof!', 18,-42);
    ctx.fillStyle='rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.moveTo(18,-36); ctx.lineTo(14,-36); ctx.lineTo(16,-30); ctx.closePath(); ctx.fill();
  }

  ctx.restore();
}

// ─── Draw Collectible ─────────────────────────────────────────────────────
function drawCollectible(c, t) {
  if (c.collected) return;
  ctx.save();
  const bob = Math.sin(t*3 + c.bob)*4;
  ctx.translate(c.x + c.w/2, c.y + c.h/2 + bob);

  if (c.type === 'yarn') {
    ctx.fillStyle='#ff6eb4';
    ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.5)'; ctx.lineWidth=2;
    for (let a=0; a<Math.PI*2; a+=Math.PI/3) {
      ctx.beginPath();
      ctx.moveTo(Math.cos(a+t)*14, Math.sin(a+t)*14);
      ctx.bezierCurveTo(
        Math.cos(a+1+t)*8, Math.sin(a+1+t)*8,
        Math.cos(a+2+t)*8, Math.sin(a+2+t)*8,
        Math.cos(a+Math.PI+t)*14, Math.sin(a+Math.PI+t)*14
      );
      ctx.stroke();
    }
    ctx.strokeStyle='rgba(255,255,255,0.3)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.stroke();

  } else if (c.type === 'fish') {
    ctx.fillStyle='#50c8fa';
    ctx.beginPath();
    ctx.ellipse(0,0,18,10,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18,0); ctx.lineTo(-28,-8); ctx.lineTo(-28,8); ctx.closePath();
    ctx.fillStyle='#2ab8ea'; ctx.fill();
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(8,0,4,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#222'; ctx.beginPath(); ctx.arc(9,0,2,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.3)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.arc(0,0,8,Math.PI*0.8,Math.PI*0.2); ctx.stroke();
    ctx.fillStyle='rgba(255,255,150,0.8)';
    ctx.font='12px serif'; ctx.fillText('✨',6,-10);

  } else {
    ctx.font='28px serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    const icons = { magnet:'🧲', shield:'🛡️', boost:'⚡' };
    ctx.fillText(icons[c.type]||'?', 0, 0);
  }

  ctx.restore();
}

// ─── Draw platform tiles ──────────────────────────────────────────────────
function drawPlatform(p) {
  const tileW = 40;
  const cols = Math.ceil(p.w / tileW);
  for (let i = 0; i < cols; i++) {
    const tx = p.x + i * tileW;
    const tw = Math.min(tileW, p.x + p.w - tx);
    drawRoundRect(tx, p.y, tw, p.h, 3, '#2d2040');
    drawRoundRect(tx+1, p.y, tw-2, 8, 2, '#3d3060');
    ctx.strokeStyle = 'rgba(100,80,140,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(tx, p.y+8); ctx.lineTo(tx+tw, p.y+8); ctx.stroke();
    if (i%2===0) {
      ctx.beginPath(); ctx.moveTo(tx+tileW/2, p.y+8); ctx.lineTo(tx+tileW/2, p.y+p.h); ctx.stroke();
    }
  }
  const grad = ctx.createLinearGradient(0, p.y+p.h, 0, p.y+p.h+12);
  grad.addColorStop(0, 'rgba(0,0,0,0.3)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(p.x, p.y+p.h, p.w, 12);
}

// ─── Draw background ─────────────────────────────────────────────────────
function drawBackground(t) {
  const sky = ctx.createLinearGradient(0,0,0,H);
  sky.addColorStop(0, '#0a0520');
  sky.addColorStop(0.5, '#1a0a3e');
  sky.addColorStop(1, '#2a1050');
  ctx.fillStyle = sky;
  ctx.fillRect(0,0,W,H);

  bgStars.forEach(s => {
    s.twinkle += 0.02;
    const a = 0.4 + Math.sin(s.twinkle)*0.35;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.fill();
  });

  ctx.save();
  ctx.translate(W*0.85, H*0.12);
  ctx.fillStyle = '#fff8e0';
  ctx.beginPath(); ctx.arc(0,0,30,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#f0e8c8';
  ctx.beginPath(); ctx.arc(0,0,28,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='rgba(200,180,100,0.3)';
  ctx.beginPath(); ctx.arc(0,0,36,0,Math.PI*2); ctx.fill();
  ctx.restore();

  const buildings = [
    {x:0,w:80,h:120},{x:90,w:60,h:100},{x:160,w:90,h:150},{x:260,w:70,h:110},
    {x:340,w:100,h:180},{x:450,w:60,h:90},{x:520,w:80,h:140},{x:610,w:90,h:160},
    {x:710,w:70,h:120},{x:790,w:110,h:200},{x:910,w:80,h:130},{x:1000,w:60,h:90},
    {x:1070,w:90,h:160}
  ];
  buildings.forEach(b => {
    const bx = ((b.x - t * gameSpeed * 0.04 * 60) % (W+200) + W + 200) % (W+200) - 100;
    ctx.fillStyle = 'rgba(20,10,45,0.9)';
    ctx.fillRect(bx, H*0.75 - b.h, b.w, b.h + 40);
    ctx.fillStyle='rgba(255,240,100,0.15)';
    for(let wx=bx+8; wx<bx+b.w-8; wx+=18) {
      for(let wy=H*0.75-b.h+10; wy<H*0.75-10; wy+=22) {
        if(Math.sin(wx*wy*0.001)>0.1) ctx.fillRect(wx,wy,10,12);
      }
    }
  });

  clouds.forEach(c => {
    c.x -= c.speed * (gameSpeed * 0.05);
    if (c.x < -200) c.x = W + 100;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale, c.scale);
    ctx.globalAlpha = c.opacity;
    ctx.fillStyle = '#e8d0ff';
    [[-30,0,40],[-10,-18,35],[20,0,38],[50,-10,30],[70,5,25]].forEach(([cx,cy,r])=>{
      ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.fill();
    });
    ctx.restore();
  });

  const mist = ctx.createLinearGradient(0, GROUND_Y+28, 0, H);
  mist.addColorStop(0, 'rgba(40,15,80,0.0)');
  mist.addColorStop(0.2, 'rgba(30,10,60,0.4)');
  mist.addColorStop(1, 'rgba(10,5,30,0.9)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, GROUND_Y+28, W, H - GROUND_Y - 28);
}

// ─── Input ────────────────────────────────────────────────────────────────
function doJump() {
  if (state !== 'playing') return;
  if (player.jumpsLeft > 0) {
    player.vy = JUMP_FORCE * (powerups.boost > 0 ? 1.15 : 1);
    player.onGround = false;
    player.jumpsLeft--;
    sfxJump();
    spawnParticles(player.x + player.w/2, player.y + player.h, '#c97ce6', 5, 2);
  }
}

document.addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
});
canvas.addEventListener('click', doJump);
canvas.addEventListener('touchstart', e => { e.preventDefault(); doJump(); }, { passive:false });

// ─── Collision detection ──────────────────────────────────────────────────
function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh, shrink=0) {
  return ax+shrink < bx+bw-shrink &&
         ax+aw-shrink > bx+shrink &&
         ay+shrink < by+bh-shrink &&
         ay+ah-shrink > by+shrink;
}

// ─── Game reset ───────────────────────────────────────────────────────────
function resetGame() {
  score = 0; lives = 3; combo = 0;
  gameSpeed = INITIAL_SPEED; frameCount = 0;
  shakeX = shakeY = shakeMag = 0;
  powerups = { magnet:0, shield:0, boost:0 };
  particles = []; floaters = []; collectibles = []; obstacles = [];
  player.x = W * 0.18;
  player.y = GROUND_Y - player.h;
  player.vy = 0; player.vx = 0;
  player.onGround = true;
  player.jumpsLeft = 2;
  player.frame = 0; player.frameTimer = 0;
  player.state = 'run';
  player.hurtTimer = 0;
  player.invincible = 0;
  updateHUD();
  initPlatforms();
  initBG();
  for (let i=1; i<=4; i++) spawnCollectible(W*0.4 + i*180);
}

// ─── HUD updates ─────────────────────────────────────────────────────────
function updateHUD() {
  document.getElementById('score-val').textContent = score;
  document.getElementById('best-val').textContent = highScore;
  ['h1','h2','h3'].forEach((id,i)=>{
    document.getElementById(id).classList.toggle('lost', i >= lives);
  });
  ['magnet','shield','boost'].forEach(p=>{
    document.getElementById('pu-'+p).classList.toggle('active', powerups[p]>0);
  });
  const cb = document.getElementById('combo-banner');
  document.getElementById('combo-num').textContent = combo;
  cb.classList.toggle('show', combo >= 2);
}

// ─── Main game update ─────────────────────────────────────────────────────
let lastTime = 0;
function update(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;

  if (state !== 'playing') { render(ts/1000); requestAnimationFrame(update); return; }

  const t = ts / 1000;
  frameCount++;

  gameSpeed = Math.min(INITIAL_SPEED + Math.floor(score/8) * SPEED_STEP, MAX_SPEED);

  player.frameTimer += dt * 12;
  if (player.frameTimer > 1) { player.frame++; player.frameTimer = 0; }

  ['magnet','shield','boost'].forEach(p=>{ if(powerups[p]>0) powerups[p]-=dt; });

  player.vy += GRAVITY;
  player.y += player.vy;

  if (!player.onGround) {
    player.state = player.vy < 0 ? 'jump' : 'fall';
  } else {
    player.state = 'run';
  }

  if (player.hurtTimer > 0) { player.hurtTimer -= dt; player.invincible -= dt; }

  player.onGround = false;
  platforms.forEach(p => {
    if (player.vy >= 0 &&
        player.x + 8 < p.x + p.w &&
        player.x + player.w - 8 > p.x &&
        player.y + player.h > p.y &&
        player.y + player.h < p.y + p.h + 12) {
      player.y = p.y - player.h;
      player.vy = 0;
      player.onGround = true;
      player.jumpsLeft = 2;
    }
  });

  if (player.y > H + 60) {
    takeDamage();
    player.y = GROUND_Y - player.h;
    player.vy = 0;
  }

  const speedPx = gameSpeed * (powerups.boost > 0 ? 1.4 : 1);
  platforms.forEach(p => p.x -= speedPx);
  platforms = platforms.filter(p => p.x + p.w > -100);

  const lastP = platforms.reduce((m,p)=>p.x>m.x?p:m, platforms[0]||{x:0,w:0});
  if (lastP.x + lastP.w < W + 200) {
    spawnPlatform(lastP.x + lastP.w + 2);
  }

  collectibles.forEach(c => { c.x -= speedPx; });
  collectibles = collectibles.filter(c => c.x > -80 && !c.collected);

  if (frameCount % Math.max(60, 100 - score*2) === 0) {
    spawnCollectible(W + 100 + Math.random()*200);
  }

  obstacles.forEach(o => { o.x -= speedPx; o.frameTimer += dt*8; });
  obstacles = obstacles.filter(o => o.x > -100);
  if (frameCount % Math.max(90, 160 - score*3) === 0 && score > 2) {
    spawnObstacle(W + 60 + Math.random()*150);
  }

  if (powerups.magnet > 0) {
    collectibles.forEach(c => {
      if (c.collected) return;
      const dx = (player.x+player.w/2) - (c.x+c.w/2);
      const dy = (player.y+player.h/2) - (c.y+c.h/2);
      const d = Math.sqrt(dx*dx+dy*dy);
      if (d < 180 && d > 0) { c.x += dx/d * 4; c.y += dy/d * 4; }
    });
  }

  collectibles.forEach(c => {
    if (c.collected) return;
    if (!rectsOverlap(player.x, player.y, player.w, player.h, c.x, c.y, c.w, c.h, 6)) return;
    c.collected = true;
    if (c.type === 'yarn') {
      const pts = 1 * Math.max(1, combo);
      score += pts; combo++;
      if (combo >= 2) sfxCombo(); else sfxCollect();
      spawnParticles(c.x+c.w/2, c.y+c.h/2, '#ff6eb4', 10, 3);
      spawnFloater(c.x, c.y, combo>=2 ? `+${pts} x${combo}` : `+${pts}`);
    } else if (c.type === 'fish') {
      const pts = 3 * Math.max(1, combo);
      score += pts; combo++;
      sfxFish();
      spawnParticles(c.x+c.w/2, c.y+c.h/2, '#50c8fa', 14, 4);
      spawnFloater(c.x, c.y, `🐟 +${pts}`);
    } else {
      powerups[c.type] = 8;
      sfxPowerup();
      spawnParticles(c.x+c.w/2, c.y+c.h/2, '#ffd700', 16, 4);
      spawnFloater(c.x, c.y, c.type==='magnet'?'🧲 Magnet!':c.type==='shield'?'🛡️ Shield!':'⚡ Boost!');
    }
    updateHUD();
  });

  obstacles.forEach(o => {
    if (!rectsOverlap(player.x, player.y, player.w, player.h, o.x, o.y, o.w, o.h, 8)) return;
    if (player.invincible > 0) return;
    o.barked = true;
    setTimeout(()=>{ o.barked=false; }, 600);
    takeDamage();
  });

  particles.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += 0.08;
    p.life -= p.decay;
  });
  particles = particles.filter(p => p.life > 0);
  floaters.forEach(f => { f.y += f.vy; f.life -= 0.02; });
  floaters = floaters.filter(f => f.life > 0);

  shakeMag *= 0.88;
  shakeX = (Math.random()-0.5)*shakeMag;
  shakeY = (Math.random()-0.5)*shakeMag;

  render(t);
  requestAnimationFrame(update);
}

function takeDamage() {
  if (powerups.shield > 0) {
    powerups.shield = 0;
    spawnParticles(player.x+player.w/2, player.y, '#64c8ff', 20, 5);
    sfxCollect(); updateHUD(); return;
  }
  if (player.invincible > 0) return;
  lives--; combo = 0;
  player.hurtTimer = 1.5;
  player.invincible = 1.5;
  player.state = 'hurt';
  shakeMag = 14;
  sfxHit();
  spawnParticles(player.x+player.w/2, player.y+player.h/2, '#ff4466', 20, 5);
  updateHUD();
  if (lives <= 0) endGame();
}

function endGame() {
  state = 'dead';
  sfxGameOver();
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('purrfect_hs', highScore);
  }
  document.getElementById('overlay').classList.remove('hidden');
  document.getElementById('final-score').style.display = 'block';
  document.getElementById('final-score').textContent = `Score: ${score}`;
  document.getElementById('high-score-label').textContent = score >= highScore ? '🏆 New High Score!' : `Best: ${highScore}`;
  document.getElementById('play-btn').textContent = '▶ Play Again';
}

// ─── Render ───────────────────────────────────────────────────────────────
function render(t) {
  ctx.clearRect(0,0,W,H);
  ctx.save();
  ctx.translate(shakeX, shakeY);
  drawBackground(t);
  platforms.forEach(drawPlatform);
  collectibles.forEach(c => drawCollectible(c, t));
  obstacles.forEach(o => drawDog(o, t));
  particles.forEach(p => {
    ctx.save();
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  });
  drawCat(
    player.x + player.w/2,
    player.y + player.h,
    player.state, player.frame, player.hurtTimer, t
  );
  floaters.forEach(f => {
    ctx.save();
    ctx.globalAlpha = f.life;
    ctx.font = 'bold 16px Inter';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = '#fff';
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  });
  ctx.restore();
}

// ─── Menu button ─────────────────────────────────────────────────────────
document.getElementById('play-btn').addEventListener('click', () => {
  resetGame();
  state = 'playing';
  document.getElementById('overlay').classList.add('hidden');
  document.getElementById('final-score').style.display = 'none';
  updateHUD();
  getAudio();
});

// ─── Init ─────────────────────────────────────────────────────────────────
initBG();
initPlatforms();
player.x = W * 0.18;
player.y = GROUND_Y - player.h;
document.getElementById('best-val').textContent = highScore;

requestAnimationFrame(ts => {
  lastTime = ts;
  requestAnimationFrame(update);
});
