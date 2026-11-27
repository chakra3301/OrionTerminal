export const WELCOME_COPY = {
  rosie: 'A familiar signal. Ready when you are.',
  mxshy: 'A little wonder. Room to grow.',
  ang3l: 'Quiet lift. A powerful arrival.',
  suki: 'Steady hands. A sharper edge.',
  jester: 'A little chaos. Your kind of magic.',
};

function printedText(text, region, spec, title) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'), label = document.createElementNS(ns, 'text');
  const width = spec.w * region.w / 100, height = spec.h * region.h / 100;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  label.setAttribute('x', '0'); label.setAttribute('y', String(height * .81));
  label.setAttribute('font-family', title ? 'Tektur, system-ui, sans-serif' : 'JetBrains Mono, monospace');
  label.setAttribute('font-weight', title ? '700' : '400');
  label.setAttribute('font-size', String(height * (title ? 1 : .73)));
  label.setAttribute('fill', title ? '#eceef0' : '#16191c');
  label.setAttribute('textLength', String(width * (title ? .82 : 1)));
  label.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  label.textContent = text; svg.append(label);
  return svg;
}

export function populateWelcomeCard({ host, companion, spec, card, animate, reduced }) {
  if (!spec) {
    const fallback = document.createElement('div'); fallback.className = 'ccard-empty';
    for (const [tag, text] of [['span', 'ORION STUDIO'], ['b', companion.name], ['span', WELCOME_COPY[companion.id]]]) {
      const label = document.createElement(tag); label.textContent = text; fallback.append(label);
    }
    host.replaceChildren(fallback);
    return true;
  }
  host.style.aspectRatio = `${spec.w} / ${spec.h}`;
  const art = document.createElement('div');
  art.className = `ccard-art${reduced || !animate ? ' is-still' : ''}`;
  art.setAttribute('aria-hidden', 'true');
  const base = new Image(); base.className = 'ccard-base'; base.alt = ''; base.draggable = false; base.src = card.clean;
  art.append(base);
  for (const r of spec.regions) {
    const t = document.createElement('i'); t.className = `ccard-txt is-${r.type}`;
    Object.assign(t.style, { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });
    if (r.id === 'title-1' || r.id === 'blurb') {
      t.classList.add('live-card-copy');
      t.append(printedText(r.id === 'title-1' ? 'STUDIO' : WELCOME_COPY[companion.id], r, spec, r.id === 'title-1'));
    } else {
      Object.assign(t.style, {
        backgroundImage: `url(${card.art})`,
        backgroundSize: `${10000 / r.w}% ${10000 / r.h}%`,
        backgroundPosition: `${r.w >= 100 ? 0 : r.x / (100 - r.w) * 100}% ${r.h >= 100 ? 0 : r.y / (100 - r.h) * 100}%`,
      });
    }
    t.style.setProperty('--d', `${r.delay + .1}s`);
    t.style.setProperty('--n', String(Math.max(1, r.chars || 1)));
    t.style.setProperty('--t', `${r.type === 'wipe' ? r.dur || .9 : Math.max(1, r.chars) * .028}s`);
    art.append(t);
  }
  for (const [x, y] of spec.leds ?? []) {
    const led = document.createElement('b'); led.className = 'ccard-led'; led.style.left = `${x}%`; led.style.top = `${y}%`; art.append(led);
  }
  host.replaceChildren(art);
  return true;
}
