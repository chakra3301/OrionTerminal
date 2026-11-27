import { initialized, failed } from './bridge.js';

addEventListener('error', () => failed('The welcome could not finish loading. You can continue with simple setup.'));
addEventListener('unhandledrejection', () => failed('An entrance could not load. You can continue with simple setup.'));
await initialized;
try {
  await import('./room.js');
} catch (error) {
  console.error('Welcome renderer failed', error);
  failed('The 3D welcome is unavailable. You can continue with simple setup.');
}
