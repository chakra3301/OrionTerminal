import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILTIN_CHARACTERS, versionedCharacterUrl } from '@/features/characters/catalog';
import { useCharacterStore } from '@/store/characterStore';
import { useAuth } from '@/features/auth/authStore';
import { parseWelcomeChoice, type WelcomeChoice } from './profile';
import './welcomeFlow.css';

export function isWelcomeMessage(event: MessageEvent, frame: Window | null, session: string) {
  return !!frame && event.source === frame && event.origin === location.origin &&
    event.data?.channel === 'orion-welcome' && event.data?.session === session;
}

export function WelcomeFlow({ preview = false, onClose }: { preview?: boolean; onClose?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const attachFrame = useCallback((node: HTMLIFrameElement | null) => {
    if (!node && frame.current) {
      // WebKit does not consistently deliver pagehide when an iframe is removed.
      // Stop its animation loop and release the WebGL context before detaching.
      frame.current.contentWindow?.dispatchEvent(new Event('pagehide'));
    }
    frame.current = node;
  }, []);
  const [session] = useState(() => crypto.randomUUID());
  const [simple, setSimple] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(true);
  const [name, setName] = useState(() => useAuth.getState().displayName ?? '');
  const [companionId, setCompanionId] = useState(() => {
    const selected = useCharacterStore.getState().selectedId;
    return BUILTIN_CHARACTERS.some(c => c.id === selected) ? selected : 'rosie';
  });
  const [retryChoice, setRetryChoice] = useState<WelcomeChoice | null>(null);
  const saveRef = useRef<(choice: WelcomeChoice) => Promise<void>>(async () => {});

  saveRef.current = async choice => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true); setProblem(''); setRetryChoice(choice);
    try {
      if (preview) onClose?.();
      else await useAuth.getState().completeWelcome(choice);
    } catch (error) {
      if (mounted.current) setProblem(error instanceof Error ? error.message : 'Could not save setup. Please try again.');
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function receive(event: MessageEvent) {
      if (!isWelcomeMessage(event, frame.current?.contentWindow ?? null, session)) return;
      const message = event.data;
      if (message.type === 'ready') {
        frame.current?.contentWindow?.postMessage({ channel: 'orion-welcome', session, type: 'init', profile: {
          name, companionId,
          models: Object.fromEntries(BUILTIN_CHARACTERS.map(c => [c.id, versionedCharacterUrl(c.url)])),
        } }, location.origin === 'null' ? '*' : location.origin);
      } else if (message.type === 'phase') {
        const choice = parseWelcomeChoice(message.profile);
        if (choice) { setName(choice.name); setCompanionId(choice.companionId); }
        if (message.phase === 'name' || message.phase === 'pick') clearTimeout(timer);
      } else if (message.type === 'complete') {
        const choice = parseWelcomeChoice(message.profile);
        if (choice) { clearTimeout(timer); void saveRef.current(choice); }
      } else if (message.type === 'failed') {
        clearTimeout(timer);
        setProblem('The 3D welcome is unavailable. You can continue with simple setup.');
      }
    }
    window.addEventListener('message', receive);
    timer = setTimeout(() => setProblem('Still loading. You can continue with simple setup.'), 30_000);
    return () => { mounted.current = false; clearTimeout(timer); window.removeEventListener('message', receive); };
    // Initial values stay stable for this iframe session; edits happen inside it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  return <section className="ot-welcome-flow" aria-label={preview ? 'Welcome preview' : 'Welcome to Orion Studio'}>
    {!simple && <iframe ref={attachFrame} title="Orion Studio welcome" src={`welcome.html?session=${encodeURIComponent(session)}`}
      sandbox="allow-scripts allow-same-origin" />}
    {simple && <form className="ot-welcome-simple" onSubmit={event => {
      event.preventDefault();
      const choice = parseWelcomeChoice({ name, companionId });
      if (choice) void saveRef.current(choice);
    }}>
      <span className="ot-welcome-kicker">ORION STUDIO</span>
      <h1>Ready when you are.</h1>
      <label htmlFor="welcome-local-name">Your name</label>
      <input id="welcome-local-name" autoFocus maxLength={24} value={name} onChange={e => setName(e.target.value)} disabled={busy} />
      <fieldset disabled={busy}><legend>Choose your companion</legend><div className="ot-welcome-choices">
        {BUILTIN_CHARACTERS.map(c => <label key={c.id}>
          <input type="radio" name="companion" value={c.id} checked={companionId === c.id} onChange={() => setCompanionId(c.id)} />
          <img src={c.card?.clean ?? c.card?.art} alt="" /><span>{c.name}</span>
        </label>)}
      </div></fieldset>
      <p>Your profile stays on this Mac. You can change your companion later.</p>
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" disabled={busy || !parseWelcomeChoice({ name, companionId })}>{busy ? 'Opening Studio…' : preview ? 'Return to Studio' : 'Enter Studio →'}</button>
    </form>}
    {!simple && (problem || busy) && <div className="ot-welcome-status" role={problem ? 'alert' : 'status'}>
      <p>{busy ? 'Opening Studio…' : problem}</p>
      {problem && !busy && retryChoice && !simple && <button onClick={() => void saveRef.current(retryChoice)}>Try again</button>}
      {problem && !busy && !simple && !retryChoice && <button onClick={() => { setSimple(true); setProblem(''); }}>Continue with simple setup</button>}
    </div>}
    {!busy && <nav className="ot-welcome-host-controls" aria-label="Welcome options">
      {preview && <button onClick={onClose}>Close preview</button>}
      {!simple && <button onClick={() => { setSimple(true); setProblem(''); }}>Simple setup</button>}
    </nav>}
  </section>;
}
