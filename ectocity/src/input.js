// Keyboard + mouse with pointer lock. Consumers read `keys`, poll edge-triggered
// `pressed()`, and drain accumulated mouse delta once per frame.

export const Input = {
  keys: Object.create(null),
  justPressed: Object.create(null),
  mouse: { dx: 0, dy: 0, left: false, right: false },
  locked: false,
  enabled: true,
  _el: null,

  attach(el) {
    this._el = el;

    addEventListener('keydown', (e) => {
      const c = e.code;
      if (!this.keys[c]) this.justPressed[c] = true;
      this.keys[c] = true;
      // Stop the browser scrolling / quick-finding underneath the game.
      if (
        ['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
          'KeyE', 'KeyG', 'KeyF', 'KeyT', 'Slash'].includes(c)
      ) e.preventDefault();
    });

    addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    // Release everything if the tab loses focus, otherwise keys stick down.
    addEventListener('blur', () => {
      this.keys = Object.create(null);
      this.mouse.left = false;
      this.mouse.right = false;
    });

    // Bound to the window rather than the canvas: once pointer lock is active
    // the events are retargeted anyway, and overlays must not swallow them.
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
    });

    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });

    el.addEventListener('contextmenu', (e) => e.preventDefault());

    addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (!this.locked) {
        this.mouse.left = false;
        this.mouse.right = false;
      }
      this.onLockChange?.(this.locked);
    });
  },

  requestLock() {
    this._el?.requestPointerLock?.();
  },

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  },

  // True exactly once per physical key press.
  pressed(code) {
    if (this.justPressed[code]) {
      this.justPressed[code] = false;
      return true;
    }
    return false;
  },

  down(code) {
    return !!this.keys[code];
  },

  // Called at the end of every frame.
  endFrame() {
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    this.justPressed = Object.create(null);
  },
};
