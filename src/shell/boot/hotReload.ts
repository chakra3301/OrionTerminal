import { hasPlayed } from './policy';
type HotClient = {
  on: (event: 'vite:beforeUpdate', callback: () => void) => void;
  off?: (event: 'vite:beforeUpdate', callback: () => void) => void;
};
export function watchBootReload(hot: HotClient | undefined, finish: () => void) {
  const onUpdate = () => { if (hasPlayed()) finish(); };
  hot?.on('vite:beforeUpdate', onUpdate);
  return () => hot?.off?.('vite:beforeUpdate', onUpdate);
}
