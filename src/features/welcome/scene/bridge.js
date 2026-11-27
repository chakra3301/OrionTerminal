const session = new URLSearchParams(location.search).get('session');
const origin = location.origin;
const targetOrigin = origin === 'null' ? '*' : origin;
let resolveInitial;
export let initial;
export const initialized = new Promise(resolve => { resolveInitial = resolve; });

function send(type, payload = {}) {
  if (parent !== window && session) parent.postMessage({ channel: 'orion-welcome', session, type, ...payload }, targetOrigin);
}

addEventListener('message', event => {
  if (event.source !== parent || event.origin !== origin || event.data?.channel !== 'orion-welcome' || event.data?.session !== session) return;
  if (event.data.type === 'init' && !initial) {
    initial = event.data.profile;
    resolveInitial(initial);
  }
});

export const complete = profile => send('complete', { profile });
export const failed = message => send('failed', { message });
export const phaseChanged = (phase, profile) => send('phase', { phase, profile });
send('ready');
