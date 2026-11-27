import { WELCOME_COPY } from './welcome-cards.js';

export function mountWelcomePolish(api) {
  const header = document.createElement('header'); header.id = 'welcomeHeader';
  header.innerHTML = '<div class="welcome-wordmark">ORION STUDIO<span>CHOOSE YOUR COMPANION</span></div><button id="welcomeBack" type="button">← Username</button>';
  const tools = document.createElement('nav'); tools.id = 'welcomeTools'; tools.setAttribute('aria-label', 'Welcome controls');
  tools.innerHTML = '<button id="welcomeReplay" type="button">Replay welcome</button><button id="welcomeSkip" type="button">Skip entrance →</button>';
  const caption = document.createElement('p'); caption.id = 'companionBlurb'; caption.setAttribute('aria-hidden', 'true');
  document.querySelector('#pick .info').append(caption);
  const hint = document.createElement('p'); hint.id = 'companionHint'; hint.textContent = 'You can change your companion later.'; document.querySelector('#pick').append(hint);
  const next = document.createElement('button'); next.id = 'welcomeContinue'; next.type = 'button'; next.className = 'hit'; next.textContent = 'Enter ↵'; document.querySelector('#name').append(next);
  const finish = document.createElement('section'); finish.id = 'welcomeFinish'; finish.setAttribute('aria-label', 'Welcome complete');
  finish.innerHTML = '<span class="welcome-eyebrow">ORION STUDIO / WELCOME</span><h1 id="finishTitle" tabindex="-1"></h1><p id="finishCompanion"></p><div><button id="entranceReplay" type="button">↺ Replay entrance</button><button id="companionAgain" type="button">Choose another</button></div><small>Welcome preview</small>';
  document.body.append(header, tools, finish);
  const $ = id => document.getElementById(id);
  let disposed = false, lastPhase = '', lastId = '', focusListAfterSelection = false;
  const cleanups = [];
  const on = (target, name, fn, options) => { target.addEventListener(name, fn, options); cleanups.push(() => target.removeEventListener(name, fn, options)); };
  on($('welcomeReplay'), 'click', () => api.name());
  on($('welcomeBack'), 'click', () => api.back());
  on(next, 'click', () => api.submit());
  on($('welcomeSkip'), 'click', () => api.skip());
  on($('entranceReplay'), 'click', () => api.replay());
  on($('companionAgain'), 'click', () => api.pick());
  on(document.querySelector('#nameInput'), 'input', () => { next.disabled = !api.validName(); });

  function render() {
    const state = api.state();
    const { phase, companion: c } = state;
    if (phase !== lastPhase) {
      const previous = lastPhase; lastPhase = phase;
      header.hidden = phase !== 'pick';
      tools.hidden = ['boot', 'traverse', 'descend', 'ascend'].includes(phase);
      $('welcomeReplay').hidden = phase === 'name';
      $('welcomeSkip').hidden = phase !== 'chosen' || state.reduced;
      finish.hidden = phase !== 'desk';
      for (const id of ['name', 'pick', 'done']) {
        const visible = (id === 'name' && phase === 'name') || (id === 'pick' && phase === 'pick') || (id === 'done' && phase === 'chosen');
        $(id).inert = !visible; $(id).setAttribute('aria-hidden', String(!visible));
      }
      if (phase === 'desk' && !api.integrated) {
        $('finishTitle').textContent = `Ready when you are, ${state.name}.`;
        $('finishCompanion').textContent = `${c.name} is with you.`;
        $('finishTitle').focus({ preventScroll: true });
      }
      if (phase === 'pick' && previous !== 'boot') $('chooseBtn').focus({ preventScroll: true });
      if (phase === 'name') next.disabled = !api.validName();
    }
    if (c.id !== lastId) {
      lastId = c.id; caption.textContent = WELCOME_COPY[c.id];
      $('cSr').textContent = `${c.code}, ${c.name}. ${WELCOME_COPY[c.id]}`;
      for (const b of document.querySelectorAll('#list button')) b.tabIndex = b.getAttribute('aria-selected') === 'true' ? 0 : -1;
      if (focusListAfterSelection) {
        document.querySelector('#list [aria-selected="true"]')?.focus();
        focusListAfterSelection = false;
      }
    }
    if (phase === 'pick') {
      $('chooseBtn').disabled = !state.ready;
      $('chooseBtn').setAttribute('aria-busy', String(!state.ready));
      hint.textContent = state.ready ? 'You can change your companion later.' : 'Preparing your entrance…';
    }
  }

  const observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-phase'] });
  observer.observe($('list'), { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  api.ready.then(render).catch(render);
  on(document, 'keydown', e => {
    if (e.key === 'Escape' && api.state().phase === 'chosen') { e.preventDefault(); e.stopPropagation(); api.cancel(); }
    if (api.state().phase === 'pick' && document.activeElement?.closest('#list') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      focusListAfterSelection = true;
    }
  });
  function dispose() {
    disposed = true; observer.disconnect(); cleanups.forEach(fn => fn());
  }
  on(window, 'pagehide', dispose, { once: true });
  render();
  return { inspect: () => ({ phase: api.state().phase, companion: api.state().companion.id, audio: { enabled: false, state: 'disabled' }, disposed }), dispose };
}
