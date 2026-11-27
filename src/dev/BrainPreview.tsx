import { createRoot } from 'react-dom/client';
import { mockIPC } from '@tauri-apps/api/mocks';
import { useState } from 'react';
import { BrainView } from '@/apps/archives/brain/BrainView';
import { useNotesStore, type Note } from '@/store/notesStore';
import { useArchives } from '@/apps/archives/useArchives';
import { useThemeStore } from '@/store/themeStore';
import '@fontsource/jetbrains-mono/400.css';
import '@/styles/tokens.css';
import '@/styles/themes.css';
import '@/styles.css';

if (!import.meta.env.DEV) throw new Error('Brain review is development-only.');
// Only in-memory fixture stores and mocked read queries; never the owner's native database.
mockIPC(command => {
  if (command === 'plugin:sql|load') return 'brain-fixture';
  if (command === 'plugin:sql|select') return [];
  throw new Error(`Native action unavailable in Brain review: ${command}`);
}, { shouldMockEvents: true });
useThemeStore.getState().hydrate('minimal');
const fixture = (count: number) => new Map(Array.from({ length: count }, (_, i) => {
  const id = `brain-review-${i}`, title = ['Archives', 'Research', 'Studio', 'Ideas', 'Projects', 'Memory', 'Design', 'Notes'][i % 8] + ` ${i + 1}`;
  const note: Note = { id, title, kind: i % 13 === 0 ? 'project' : i % 7 === 0 ? 'journal' : 'note', plaintext: '', blocks: [], parentId: i > 7 ? `brain-review-${i % 8}` : null, collectionId: null, tags: [`group-${i % 8}`, `topic-${i % 5}`], location: '', favorite: false, createdAt: 1, updatedAt: 1 };
  return [id, note];
}));
useNotesStore.setState({ notes: fixture(96), loaded: true });
function BrainReview() {
  const [count, setCount] = useState(96);
  const view = useArchives(s => s.view), open = useArchives(s => s.openNoteId);
  return <main style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
    <header style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 18px', borderBottom: '1px solid var(--work-line)', fontSize: 12 }}><strong>Orion Studio · Integrated Brain</strong><span>In-memory review archive</span><select aria-label="Review graph size" value={count} onChange={e => { const n = Number(e.target.value); setCount(n); useNotesStore.setState({ notes: fixture(n) }); }}><option value="0">Empty</option><option value="1">One record</option><option value="96">96 records</option><option value="800">800 records</option></select><output id="review-navigation">{view}{open ? ` · ${open}` : ''}</output></header>
    <BrainView />
  </main>;
}
createRoot(document.getElementById('root')!).render(<BrainReview />);
