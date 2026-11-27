import { useEffect, useState } from 'react';
import type { BrainColours, BrainMode, BrainStyle } from './scene/BrainScene';

export type BrainAppearance = {
  style: BrainStyle;
  mode: BrainMode | 'theme';
  colours: Partial<Record<`${BrainStyle}:${BrainMode}`, BrainColours>>;
  autoForms: boolean;
  cameraTravel: boolean;
};
export const BRAIN_APPEARANCE_KEY = 'orion.brain-appearance.v1';
export const DEFAULT_BRAIN_APPEARANCE: BrainAppearance = { style: 'atlas', mode: 'theme', colours: {}, autoForms: true, cameraTravel: true };
export function validColours(value: unknown): value is BrainColours {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  return typeof c.nodes === 'string' && /^#[\da-f]{6}$/i.test(c.nodes) && typeof c.threads === 'string' && /^#[\da-f]{6}$/i.test(c.threads);
}
export function parseBrainAppearance(raw: string | null): BrainAppearance {
  const result: BrainAppearance = { ...DEFAULT_BRAIN_APPEARANCE, colours: {} };
  try {
    const data = JSON.parse(raw ?? 'null');
    if (data?.version !== 1) return result;
    if (data.style === 'studio' || data.style === 'atlas') result.style = data.style;
    if (['theme', 'light', 'dark'].includes(data.mode)) result.mode = data.mode;
    if (typeof data.autoForms === 'boolean') result.autoForms = data.autoForms;
    if (typeof data.cameraTravel === 'boolean') result.cameraTravel = data.cameraTravel;
    for (const style of ['atlas', 'studio'] as const) for (const mode of ['light', 'dark'] as const) {
      const key = `${style}:${mode}` as const;
      if (validColours(data.colours?.[key])) result.colours[key] = { nodes: data.colours[key].nodes.toLowerCase(), threads: data.colours[key].threads.toLowerCase() };
    }
  } catch { /* A damaged preference must never prevent opening an archive. */ }
  return result;
}
export function useBrainAppearance() {
  const [appearance, setAppearance] = useState<BrainAppearance>(() => {
    try { return parseBrainAppearance(localStorage.getItem(BRAIN_APPEARANCE_KEY)); } catch { return parseBrainAppearance(null); }
  });
  const [themeMode, setThemeMode] = useState<BrainMode>(() => document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark');
  useEffect(() => {
    const observer = new MutationObserver(() => setThemeMode(document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    try { localStorage.setItem(BRAIN_APPEARANCE_KEY, JSON.stringify({ version: 1, ...appearance })); } catch { /* Session controls still work without browser storage. */ }
  }, [appearance]);
  return { appearance, setAppearance, mode: appearance.mode === 'theme' ? themeMode : appearance.mode };
}
export function defaultBrainColours(style: BrainStyle, mode: BrainMode): BrainColours {
  return mode === 'dark'
    ? style === 'studio' ? { nodes: '#e6f4ec', threads: '#6f8e96' } : { nodes: '#dbe6de', threads: '#99aba6' }
    : style === 'studio' ? { nodes: '#273430', threads: '#5a7077' } : { nodes: '#0b0b0b', threads: '#1a1f1f' };
}
export const BRAIN_PALETTES = [
  { name: 'Sage', light: ['#47796a', '#52766c'], dark: ['#b4d6c3', '#77a995'] },
  { name: 'Glacier', light: ['#436f9b', '#527d9d'], dark: ['#b7d7eb', '#75a6cb'] },
  { name: 'Rose', light: ['#9c566d', '#985f77'], dark: ['#e1b3c7', '#bf8ca6'] },
  { name: 'Amber', light: ['#99702f', '#947d54'], dark: ['#e3cc9e', '#b5a073'] },
] as const;
