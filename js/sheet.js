// Bottom sheets for phones. A sheet snaps between named heights (for example a slim bar,
// half the screen and full screen). Drag the handle, or tap it. On wider screens the
// sheet does nothing and the element keeps its desktop layout.

const PHONE = window.matchMedia('(max-width: 760px)');
export const isPhone = () => PHONE.matches;

export class Sheet {
  /**
   * @param {HTMLElement} el
   * @param {{ states: string[], initial: string, heights: Record<string, () => number>,
   *           handle: string, onChange?: (s: string) => void, onTap?: (s: string, target: Element) => void }} o
   */
  constructor(el, o) {
    this.el = el;
    this.o = o;
    this.state = o.initial;
    this.bind();
    this.apply();
    window.addEventListener('resize', () => this.apply());
    PHONE.addEventListener('change', () => { this.apply(); this.o.onChange?.(this.state); });
  }

  height(state = this.state) {
    return isPhone() ? Math.round(this.o.heights[state]()) : 0;
  }

  set(state, { silent = false } = {}) {
    if (!this.o.states.includes(state)) return;
    const changed = state !== this.state;
    this.state = state;
    this.apply();
    if (changed && !silent) this.o.onChange?.(state);
  }

  apply() {
    this.el.dataset.sheet = this.state;
    this.el.style.height = isPhone() ? `${this.height()}px` : '';
  }

  bind() {
    let start = null;
    this.el.addEventListener('pointerdown', (e) => {
      if (!isPhone()) return;
      const grab = e.target.closest(this.o.handle);
      if (!grab || !this.el.contains(grab)) return;
      // Real buttons inside a handle area keep working as buttons.
      const btn = e.target.closest('button, a, input, select');
      if (btn && !btn.matches('[data-grab]')) return;
      start = { y: e.clientY, t: performance.now(), h: this.el.getBoundingClientRect().height, target: grab, moved: false, id: e.pointerId };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dy) < 6) return;
      start.moved = true;
      this.el.classList.add('dragging');
      const hs = this.o.states.map((s) => this.height(s));
      const h = Math.max(Math.min(...hs) - 30, Math.min(Math.max(...hs) + 20, start.h - dy));
      this.el.style.height = `${h}px`;
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const s = start;
      start = null;
      this.el.classList.remove('dragging');
      if (!s.moved) {
        this.apply();
        this.o.onTap?.(this.state, s.target);
        return;
      }
      const dy = e.clientY - s.y;
      const v = dy / Math.max(1, performance.now() - s.t); // px per ms, positive = down
      const projected = s.h - dy - v * 180;
      let best = this.state;
      let bestD = Infinity;
      for (const st of this.o.states) {
        const d = Math.abs(this.height(st) - projected);
        if (d < bestD) { bestD = d; best = st; }
      }
      if (best === this.state) this.apply();
      else this.set(best);
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
