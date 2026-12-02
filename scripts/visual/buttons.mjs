/**
 * Checks on every button and button-like control, used by scripts/visual.mjs.
 *
 * `buttonAudit` runs in the page and looks at the controls as they are drawn:
 *
 *   - a control has a container: a fill, a border or a marker of its own;
 *   - its text and icons stay inside it;
 *   - controls of one kind that sit side by side are the same height, and
 *     those stacked in a column the same width;
 *   - nothing lies on top of it, so a click or a tap reaches it;
 *   - two controls do not overlap;
 *   - on a touch screen it is big enough for a finger;
 *   - a framed button keeps its fill above whatever is behind it.
 *
 * `stateAudit` runs from the script: it moves the real pointer over one
 * control of every kind on the screen, presses it without letting go on it,
 * and reaches it from the keyboard, and checks that each of the three shows.
 */

/** Everything a player can press, as the audit finds it. */
export const CONTROLS = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="radio"], input:not([type="hidden"]):not([type="file"]), select, textarea, summary';

/** Runs in the page. `touch` is whether the screen is a touch screen. Returns one line per broken rule. */
export function buttonAudit(selector, touch) {
  const problems = [];
  const ruled = '.mark';
  const W = innerWidth;
  const H = innerHeight;
  const round = (n) => Math.round(n * 10) / 10;
  const name = (el) => {
    const text = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 36);
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter((c) => !/^is-/.test(c)).slice(0, 3).join('.') : '';
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${text ? ` "${text}"` : ''}`;
  };
  const shown = (el) => {
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.05) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const alpha = (c) => {
    if (!c || c === 'transparent') return 0;
    const slash = c.match(/\/\s*([\d.]+)(%?)\s*\)$/);
    if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
    const rgba = c.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/);
    return rgba ? Number(rgba[1]) : 1;
  };
  /** The part of `el` that can be seen: its box cut down by every ancestor that clips or scrolls. */
  const visibleBox = (el) => {
    const r = el.getBoundingClientRect();
    let box = { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(W, r.right), bottom: Math.min(H, r.bottom) };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.overflowX === 'visible' && st.overflowY === 'visible' && st.clipPath === 'none') continue;
      const b = p.getBoundingClientRect();
      if (st.overflowX !== 'visible' || st.clipPath !== 'none') { box.left = Math.max(box.left, b.left); box.right = Math.min(box.right, b.right); }
      if (st.overflowY !== 'visible' || st.clipPath !== 'none') { box.top = Math.max(box.top, b.top); box.bottom = Math.min(box.bottom, b.bottom); }
    }
    return box;
  };
  /** Paint of its own: something that marks the control out from the page behind it. */
  const paint = (st) => {
    if (alpha(st.backgroundColor) >= 0.04 || st.backgroundImage !== 'none') return true;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(st[`border${side}Width`]) > 0 && st[`border${side}Style`] !== 'none' && alpha(st[`border${side}Color`]) >= 0.04) return true;
    }
    return st.boxShadow !== 'none';
  };
  const framed = (el) => {
    if (paint(getComputedStyle(el))) return true;
    for (const pseudo of ['::before', '::after']) {
      const st = getComputedStyle(el, pseudo);
      if (st.content !== 'none' && st.display !== 'none' && Number(st.opacity) > 0.05 && paint(st)) return true;
    }
    // A switch or a radio dot: the control is its track.
    for (const child of el.children) if (paint(getComputedStyle(child)) && child.getBoundingClientRect().width > 8) return true;
    return false;
  };

  // The layer the player is dealing with: a dialog, the turn-your-phone notice, the pause menu or the results.
  const layer = ['.dialog-scrim', '.rotate', '.pause', '.results'].map((s) => [...document.querySelectorAll(s)].find(shown)).find(Boolean) ?? document;
  const controls = [...layer.querySelectorAll(selector)].filter(shown);
  const seen = controls.map((el) => ({ el, r: el.getBoundingClientRect(), box: visibleBox(el), st: getComputedStyle(el) }));

  for (const c of seen) {
    const { el, r, box, st } = c;
    const vw = box.right - box.left;
    const vh = box.bottom - box.top;
    // Scrolled out of sight (a rail, a long list): nothing to judge until it is brought in.
    c.inView = vw >= Math.min(r.width, 12) - 0.5 && vh >= Math.min(r.height, 12) - 0.5;
    c.whole = vw >= r.width - 1 && vh >= r.height - 1;
    const disabled = el.disabled || el.getAttribute('aria-disabled') === 'true';
    const input = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

    // 1. A container. A cell of a ruled table is the exception: the table's rules are its edges, and it carries an arrow.
    if (!input && !el.matches(ruled) && !framed(el)) problems.push(`${name(el)} has no container: no fill, no border, only its text`);

    // 2. Content stays inside. Text is measured glyph box by glyph box, so a long word that runs past the edge is caught.
    if (c.inView && !input) {
      let worst = 0;
      let what = '';
      const note = (q, label) => {
        if (q.width < 0.5 || q.height < 0.5) return;
        const over = Math.max(r.left - q.left, q.right - r.right, r.top - q.top, q.bottom - r.bottom);
        if (over > worst) { worst = over; what = label; }
      };
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.nodeValue.trim() || !shown(n.parentElement)) continue;
        // Text that its own box cuts short (an ellipsis) is judged by that box.
        const pst = getComputedStyle(n.parentElement);
        if (pst.overflow !== 'visible' && pst.textOverflow === 'ellipsis') { note(n.parentElement.getBoundingClientRect(), `"${n.nodeValue.trim().slice(0, 24)}"`); continue; }
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const q of range.getClientRects()) note(q, `"${n.nodeValue.trim().slice(0, 24)}"`);
      }
      for (const child of el.querySelectorAll('svg, img, canvas, .meter')) if (shown(child)) note(child.getBoundingClientRect(), child.classList.contains('meter') ? 'its progress line' : 'its icon');
      if (worst > 1.5 && st.overflow === 'visible') problems.push(`${name(el)}: ${what} runs ${round(worst)} px outside it`);
      else if (worst > 1.5) problems.push(`${name(el)}: ${what} is cut off by ${round(worst)} px`);
    }

    // 3. A framed button paints its fill on a layer behind its label; without a stacking context of its own that layer drops behind the page.
    if (el.matches('.btn, .icon-btn, .cut')) {
      const before = getComputedStyle(el, '::before');
      if (before.zIndex === '-1' && st.isolation !== 'isolate' && st.zIndex === 'auto' && st.transform === 'none') problems.push(`${name(el)}: its fill can drop behind the panel it is on (no stacking context)`);
      if (st.clipPath === 'none') problems.push(`${name(el)} has lost its cut corners`);
      // Cut corners and a border do not go together: the cut takes the border with it and the slanted edges have no line.
      if (st.clipPath !== 'none' && parseFloat(st.borderTopWidth) > 0 && st.borderTopStyle !== 'none') problems.push(`${name(el)} draws its edge with a border, which its cut corners slice off`);
    }

    // 4. Big enough for a finger.
    if (touch && c.inView && !input && Math.min(r.width, r.height) < 32 && !el.closest('.segmented, .route, .slider')) {
      problems.push(`${name(el)} is ${Math.round(r.width)}×${Math.round(r.height)}: small for a finger`);
    }

    // 5. Nothing on top of it. Asked at the middle and towards each corner, where they can be seen.
    if (c.inView && !disabled && st.pointerEvents !== 'none') {
      const pts = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.2, 0.7], [0.8, 0.7]];
      const hits = [];
      for (const [fx, fy] of pts) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (x < box.left + 1 || x > box.right - 1 || y < box.top + 1 || y > box.bottom - 1) continue;
        const top = document.elementFromPoint(x, y);
        if (!top || top === el || el.contains(top) || top.contains(el)) continue;
        // A label that is the control's own row forwards the press to it.
        const row = el.closest('.field--press');
        if (row && row.contains(top)) continue;
        // Its cut corner is not part of it; the middle always is.
        if (st.clipPath !== 'none' && (fx !== 0.5 || fy !== 0.5)) continue;
        hits.push(name(top));
      }
      if (hits.length) problems.push(`${name(el)} is covered by ${[...new Set(hits)].join(', ')}: a press there does not reach it`);
    }
  }

  // 6. Two controls do not overlap.
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i];
      const b = seen[j];
      if (!a.inView || !b.inView || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      if (w > 2 && h > 2) problems.push(`${name(a.el)} and ${name(b.el)} overlap by ${Math.round(w)}×${Math.round(h)} px`);
    }
  }

  // 7. Controls of one kind in one group: the same height along a row, the same width down a column.
  const groups = new Map();
  for (const c of seen) {
    const kind = `${c.el.tagName}.${typeof c.el.className === 'string' ? c.el.className.split(/\s+/).filter((k) => k && !/^is-/.test(k) && !/--(primary|ghost|quiet|danger)$/.test(k)).join('.') : ''}`;
    if (!groups.has(c.el.parentElement)) groups.set(c.el.parentElement, new Map());
    const kinds = groups.get(c.el.parentElement);
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(c);
  }
  for (const kinds of groups.values()) {
    for (const list of kinds.values()) {
      if (list.length < 2) continue;
      // Rows: members whose tops line up.
      const rows = new Map();
      for (const c of list) { const k = Math.round(c.r.top / 3); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(c); }
      for (const row of rows.values()) {
        if (row.length < 2) continue;
        const hs = row.map((c) => c.r.height);
        if (Math.max(...hs) - Math.min(...hs) > 1.5) problems.push(`${row.length} controls in one row differ in height (${Math.round(Math.min(...hs))} to ${Math.round(Math.max(...hs))} px): ${row.slice(0, 3).map((c) => name(c.el)).join(', ')}`);
      }
      const tops = new Set(list.map((c) => Math.round(c.r.top / 3)));
      // A row that starts level and ends ragged was caught above; here, a single row whose members do not even share a top.
      const flow = getComputedStyle(list[0].el.parentElement);
      const sideways = flow.gridAutoFlow.startsWith('column') || (flow.display.includes('flex') && flow.flexDirection.startsWith('row') && flow.flexWrap === 'nowrap');
      if (sideways && tops.size > 1) {
        const hs = list.map((c) => c.r.height);
        if (Math.max(...hs) - Math.min(...hs) > 1.5) problems.push(`${list.length} controls side by side differ in height (${Math.round(Math.min(...hs))} to ${Math.round(Math.max(...hs))} px): ${list.slice(0, 3).map((c) => name(c.el)).join(', ')}`);
      }
      // A column: members that share a left edge, one under the other.
      const lefts = new Set(list.map((c) => Math.round(c.r.left / 3)));
      // Not a column when the group is rows of buttons and one of these merely shares a row with a button of another kind.
      const beside = (c) => seen.some((o) => o !== c && o.el.parentElement === c.el.parentElement && Math.abs(o.r.top - c.r.top) < 3);
      if (lefts.size === 1 && tops.size === list.length && flow.display.includes('grid') && !list.some(beside)) {
        const ws = list.map((c) => c.r.width);
        if (Math.max(...ws) - Math.min(...ws) > 1.5) problems.push(`${list.length} controls in one column differ in width (${Math.round(Math.min(...ws))} to ${Math.round(Math.max(...ws))} px): ${list.slice(0, 3).map((c) => name(c.el)).join(', ')}`);
      }
    }
  }
  return [...new Set(problems)];
}

/** Runs in the page: what a control looks like right now, as one string, so that two moments can be compared. */
export function lookOf(el) {
  const pick = (st) => [st.backgroundColor, st.backgroundImage, st.color, st.borderTopColor, st.borderBottomColor, st.borderLeftColor, st.boxShadow,
    st.outlineStyle === 'none' ? 'none' : `${st.outlineStyle} ${st.outlineWidth} ${st.outlineColor}`, st.transform, st.filter, st.opacity, st.textDecorationLine].join('|');
  const parts = [pick(getComputedStyle(el)), pick(getComputedStyle(el, '::before')), pick(getComputedStyle(el, '::after'))];
  // A switch shows its state on its track, a row on its label.
  for (const child of el.querySelectorAll('*')) { if (parts.length > 9) break; parts.push(pick(getComputedStyle(child))); }
  // A slider's handle cannot be read from a script; its track and its value can.
  const slider = el.matches('input') ? el.closest('.slider') : null;
  if (slider) for (const child of slider.querySelectorAll('.slider__track, .slider__value')) parts.push(pick(getComputedStyle(child)));
  return parts.join('||');
}

/**
 * Runs from the script, with a mouse and a keyboard. One or two controls of every kind on the screen are
 * hovered, pressed (and let go off to one side, so nothing is set off) and reached from the keyboard.
 * Returns one line per state that does not show.
 */
export async function stateAudit(page, selector, sleep) {
  const problems = [];
  /** Waits until the page has drawn the change and every transition it set off has run out. A fixed wait is not enough on a slow machine. */
  const calm = async () => {
    await page.evaluate(() => new Promise((done) => {
      const frames = (n, then) => (n ? requestAnimationFrame(() => frames(n - 1, then)) : then());
      const limit = setTimeout(done, 1600);
      frames(2, () => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))).then(() => frames(1, () => { clearTimeout(limit); done(); })));
    }));
    await sleep(40);
  };
  // The pointer rests on the page edge, where there is nothing to hover.
  const rest = async () => { await page.mouse.move(2, Math.round((page.viewport()?.height ?? 600) / 2)); await page.evaluate(() => document.activeElement?.blur?.()); await calm(); };
  await rest();
  const picked = await page.evaluate((selector) => {
    document.querySelectorAll('[data-state-probe]').forEach((el) => el.removeAttribute('data-state-probe'));
    const layer = ['.dialog-scrim', '.rotate', '.pause', '.results'].map((s) => document.querySelector(s)).find(Boolean) ?? document;
    const perKind = new Map();
    const out = [];
    for (const el of layer.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) continue;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top))) continue;
      const disabled = !!el.disabled || el.getAttribute('aria-disabled') === 'true';
      const classes = typeof el.className === 'string' ? el.className.split(/\s+/).filter((c) => c && !/^is-/.test(c)).join('.') : '';
      const on = /(^|\s)is-on(\s|$)/.test(el.className) || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-checked') === 'true';
      const kind = `${el.tagName.toLowerCase()}${classes ? '.' + classes : ''}${el.type && el.tagName === 'INPUT' ? `[${el.type}]` : ''}${disabled ? ':disabled' : ''}${on ? ':on' : ''}`;
      const n = perKind.get(kind) ?? 0;
      if (n >= (disabled ? 1 : 2)) continue;
      perKind.set(kind, n + 1);
      const text = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      el.setAttribute('data-state-probe', String(out.length));
      out.push({ i: out.length, on, kind, name: `${kind}${text ? ` "${text}"` : ''}`, x, y, disabled, tabbable: el.tabIndex >= 0, field: /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) });
      if (out.length >= 24) break;
    }
    return out;
  }, selector);

  const look = (i) => page.evaluate((i, lookSrc) => {
    const el = document.querySelector(`[data-state-probe="${i}"]`);
    // eslint-disable-next-line no-new-func
    return el ? new Function(`return (${lookSrc})`)()(el) : null;
  }, i, lookOf.toString());

  for (const c of picked) {
    const base = await look(c.i);
    if (base === null) continue;
    await page.mouse.move(c.x, c.y, { steps: 3 });
    await calm();
    const hover = await look(c.i);
    if (hover === null) { await rest(); continue; }
    if (c.disabled) {
      if (hover !== base) problems.push(`${c.name} is disabled and still lights up under the pointer`);
      await rest();
      continue;
    }
    // What is already chosen has nothing to offer the pointer; it still has to show keyboard focus.
    if (hover === base && !c.on && !c.field) problems.push(`${c.name} does not change under the pointer`);
    if (!c.field && !c.on) {
      await page.mouse.down();
      await calm();
      const pressed = await look(c.i);
      // Let go away from it: no click, nothing set off.
      await page.mouse.move(2, c.y, { steps: 2 });
      await page.mouse.up();
      if (pressed !== null && pressed === hover) problems.push(`${c.name} looks the same pressed as it does hovered`);
    }
    await rest();
    if (c.tabbable) {
      const focused = await page.evaluate((i) => {
        const el = document.querySelector(`[data-state-probe="${i}"]`);
        if (!el) return null;
        el.focus({ focusVisible: true });
        return document.activeElement === el && el.matches(':focus-visible');
      }, c.i);
      await calm();
      const focus = focused ? await look(c.i) : null;
      if (focused === false) problems.push(`${c.name} cannot be given keyboard focus`);
      else if (focus !== null && focus === base) problems.push(`${c.name} shows no sign of keyboard focus`);
      await rest();
    }
  }
  await page.evaluate(() => document.querySelectorAll('[data-state-probe]').forEach((el) => el.removeAttribute('data-state-probe')));
  return { problems, checked: picked.length };
}
