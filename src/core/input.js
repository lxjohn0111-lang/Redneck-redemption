// Keyboard / mouse / pointer-lock + on-screen touch controls.
export class Input {
  /** touchOverride: true/false from CrazyGames device detection; undefined = detect */
  constructor(canvas, touchOverride) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, rightPressed: false, wheel: 0 };
    this.locked = false;
    this.enabled = true;
    this.touch = null;
    this.onLockChange = null;
    this.isTouch = typeof touchOverride === 'boolean' ? touchOverride : ('ontouchstart' in window || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;
    this.joy = { x: 0, y: 0 };
    this.virt = new Set();
    this.virtPressed = new Set();
    this.touchLook = { dx: 0, dy: 0 };
    this.aimToggle = false;
    // free-look fallback for embeds that refuse pointer lock (sandboxed iframes):
    // the cursor is hidden, raw mouse motion turns the view and resting at an edge keeps turning
    this.freeLook = false;
    this.everLocked = false;
    this.cursorX = 0.5;

    // keys the page must not act on (scrolling, focus moves). Esc is never used by the game.
    const block = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyF']);
    window.addEventListener('keydown', (e) => {
      if (block.has(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
    window.addEventListener('blur', () => { this.down.clear(); this.mouse.left = this.mouse.right = false; });
    document.addEventListener('mousemove', (e) => {
      this.cursorX = e.clientX / Math.max(1, innerWidth);
      if (!this.locked) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('mouseleave', () => { this.cursorX = 0.5; });
    document.addEventListener('pointerlockchange', () => {
      if (this.freeLook) return;
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.everLocked = true;
      if (!this.locked) { this.mouse.left = this.mouse.right = false; }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      this.lockError = true;
      // a first-ever request failing means the host blocks pointer lock: switch to free-look for good
      if (!this.everLocked && !this.freeLook && !this.isTouch) {
        this.freeLook = true;
        document.body.classList.add('freelook');
        this.lock();
      }
    });
    if (this.isTouch) this._buildTouch();
  }

  lock() {
    if (this.freeLook) { this.locked = true; document.body.classList.add('looking'); if (this.onLockChange) this.onLockChange(true); return; }
    if (this.isTouch) { this.locked = true; if (this.onLockChange) this.onLockChange(true); return; }
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: false });
      if (p && p.catch) p.catch(() => {
        if (this.freeLook) return;
        try { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }
  unlock() {
    if (this.freeLook) { this.locked = false; this.mouse.left = this.mouse.right = false; document.body.classList.remove('looking'); if (this.onLockChange) this.onLockChange(false); return; }
    if (this.isTouch) { this.locked = false; if (this.onLockChange) this.onLockChange(false); return; }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code) { return this.down.has(code) || this.virt.has(code); }
  wasPressed(code) { return this.pressed.has(code) || this.virtPressed.has(code); }

  axis() {
    let x = 0, y = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) y += 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) y -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    x += this.joy.x; y += this.joy.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }

  get fire() { return this.mouse.left || this.virt.has('Fire'); }
  get firePressed() { return this.mouse.leftPressed || this.virtPressed.has('Fire'); }
  get aim() { return this.mouse.right || this.aimToggle; }

  lookDelta() {
    const d = { x: this.mouse.dx + this.touchLook.dx, y: this.mouse.dy + this.touchLook.dy };
    if (this.freeLook && this.locked) {
      const x = this.cursorX, E = 0.07;
      if (x < E) d.x -= ((E - x) / E) * 16;
      else if (x > 1 - E) d.x += ((x - (1 - E)) / E) * 16;
    }
    return d;
  }

  endFrame() {
    this.pressed.clear();
    this.virtPressed.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.touchLook.dx = this.touchLook.dy = 0;
    this.mouse.leftPressed = this.mouse.rightPressed = false;
    this.mouse.wheel = 0;
  }

  _buildTouch() {
    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="t-joy"><div class="t-knob"></div></div>
      <div class="t-look"></div>
      <button class="t-btn t-fire" data-k="Fire">FIRE</button>
      <button class="t-btn t-aim" data-k="Aim">AIM</button>
      <button class="t-btn t-jump" data-k="Space">JUMP</button>
      <button class="t-btn t-reload" data-k="KeyR">R</button>
      <button class="t-btn t-use" data-k="KeyE">E</button>
      <button class="t-btn t-sense" data-k="KeyV">EYE</button>
      <button class="t-btn t-focus" data-k="KeyQ">SLOW</button>
      <button class="t-btn t-swap" data-k="Swap">⇄</button>
      <button class="t-btn t-crouch" data-k="KeyC">⇩</button>
      <button class="t-btn t-run" data-k="ShiftLeft">RUN</button>
      <button class="t-btn t-pause" data-k="KeyP">II</button>`;
    document.body.appendChild(root);
    this.touch = root;
    const joy = root.querySelector('.t-joy'), knob = root.querySelector('.t-knob');
    let joyId = null, jx = 0, jy = 0;
    joy.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0]; joyId = t.identifier;
      const r = joy.getBoundingClientRect(); jx = r.left + r.width / 2; jy = r.top + r.height / 2;
      e.preventDefault();
    }, { passive: false });
    const lookArea = root.querySelector('.t-look');
    let lookId = null, lx = 0, ly = 0;
    lookArea.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; e.preventDefault(); }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          let dx = (t.clientX - jx) / 55, dy = (t.clientY - jy) / 55;
          const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
          this.joy.x = dx; this.joy.y = -dy;
          knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
        } else if (t.identifier === lookId) {
          this.touchLook.dx += (t.clientX - lx) * 2.2; this.touchLook.dy += (t.clientY - ly) * 2.2;
          lx = t.clientX; ly = t.clientY;
        }
      }
    }, { passive: true });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) { joyId = null; this.joy.x = this.joy.y = 0; knob.style.transform = ''; }
        if (t.identifier === lookId) lookId = null;
      }
    };
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    root.querySelectorAll('.t-btn').forEach((b) => {
      const k = b.dataset.k;
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (k === 'Aim') { this.aimToggle = !this.aimToggle; b.classList.toggle('on', this.aimToggle); return; }
        if (k === 'ShiftLeft') { if (this.virt.has(k)) { this.virt.delete(k); b.classList.remove('on'); } else { this.virt.add(k); b.classList.add('on'); } return; }
        this.virt.add(k); this.virtPressed.add(k);
      }, { passive: false });
      b.addEventListener('touchend', (e) => { e.preventDefault(); if (k !== 'ShiftLeft' && k !== 'Aim') this.virt.delete(k); }, { passive: false });
    });
  }
}
