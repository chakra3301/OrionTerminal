import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { WelcomeFlow } from './WelcomeFlow';

const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/features/auth/authStore', () => ({ useAuth: { getState: () => ({ displayName: null, completeWelcome: mocks.save }) } }));
vi.mock('@/store/characterStore', () => ({ useCharacterStore: { getState: () => ({ selectedId: 'rosie' }) } }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks(); mocks.save.mockResolvedValue(undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
function send(payload: object, overrides: Partial<MessageEventInit> = {}) {
  const frame = host.querySelector('iframe')!;
  const session = new URL(frame.src).searchParams.get('session');
  window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: location.origin,
    data: { channel: 'orion-welcome', session, ...payload }, ...overrides }));
}
it('accepts a valid completion only from its own frame, origin and session', async () => {
  await act(async () => root.render(<WelcomeFlow />));
  const payload = { type: 'complete', profile: { name: 'Luca', companionId: 'ang3l' } };
  await act(async () => {
    send(payload, { source: window }); send(payload, { origin: 'https://evil.example' });
    send({ ...payload, session: 'wrong' }); send({ ...payload, profile: { name: 'Luca', companionId: 'invalid' } });
  });
  expect(mocks.save).not.toHaveBeenCalled();
  await act(async () => send(payload));
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(mocks.save).toHaveBeenCalledWith({ name: 'Luca', companionId: 'ang3l' });
});
it('coalesces duplicate completion messages while a save is pending', async () => {
  mocks.save.mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(<WelcomeFlow />));
  await act(async () => {
    send({ type: 'complete', profile: { name: 'Luca', companionId: 'jester' } });
    send({ type: 'complete', profile: { name: 'Luca', companionId: 'jester' } });
  });
  expect(mocks.save).toHaveBeenCalledOnce();
});
it('closes replay without writing any profile or character state', async () => {
  const close = vi.fn(); await act(async () => root.render(<WelcomeFlow preview onClose={close} />));
  await act(async () => send({ type: 'complete', profile: { name: 'Review', companionId: 'suki' } }));
  expect(close).toHaveBeenCalledOnce(); expect(mocks.save).not.toHaveBeenCalled();
});
it('offers a retry after a failed save', async () => {
  mocks.save.mockRejectedValueOnce(new Error('disk full'));
  await act(async () => root.render(<WelcomeFlow />));
  await act(async () => send({ type: 'complete', profile: { name: 'Luca', companionId: 'mxshy' } }));
  expect(host.textContent).toContain('disk full');
  await act(async () => (Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Try again')!).click());
  expect(mocks.save).toHaveBeenCalledTimes(2);
});
it('provides a non-WebGL route to the same profile save', async () => {
  await act(async () => root.render(<WelcomeFlow />));
  await act(async () => send({ type: 'failed' }));
  await act(async () => (Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Continue with simple setup')!).click());
  expect(host.querySelector('iframe')).toBeNull();
  expect(host.querySelector('.ot-welcome-status')).toBeNull();
  const input = host.querySelector<HTMLInputElement>('#welcome-local-name')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Luca');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(mocks.save).toHaveBeenCalledWith({ name: 'Luca', companionId: 'rosie' });
});
