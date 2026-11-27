import { BUILTIN_CHARACTERS, type CustomCharacter } from '@/features/characters/catalog';
import { getDb } from '@/lib/db';

export type WelcomeChoice = { name: string; companionId: string };
export type WelcomeProfile = WelcomeChoice & { version: 1; completedAt: number };

export function parseWelcomeChoice(value: unknown): WelcomeChoice | null {
  if (!value || typeof value !== 'object') return null;
  const { name, companionId } = value as Partial<WelcomeChoice>;
  if (typeof name !== 'string' || typeof companionId !== 'string') return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 24 || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  if (!BUILTIN_CHARACTERS.some(c => c.id === companionId)) return null;
  return { name: trimmed, companionId };
}

export async function saveWelcomeProfile(choice: WelcomeChoice, characters: { custom: CustomCharacter[]; showInApps: boolean }): Promise<WelcomeProfile> {
  const valid = parseWelcomeChoice(choice);
  if (!valid) throw new Error('Choose a name and companion first.');
  const profile: WelcomeProfile = { ...valid, version: 1, completedAt: Date.now() };
  const db = await getDb();
  // One SQLite statement commits the profile, companion and first-run gate
  // together. A second window cannot overwrite an existing account/profile.
  const result = await db.execute(`INSERT INTO app_state (key, value)
    SELECT key, value FROM (
      SELECT 'welcome.profile' AS key, $1 AS value
      UNION ALL SELECT 'characters', $2
      UNION ALL SELECT 'auth.setupSkipped', 'true'
    ) WHERE NOT EXISTS (SELECT 1 FROM app_state WHERE key IN ('auth.user', 'welcome.profile'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [
    JSON.stringify(profile),
    JSON.stringify({ ...characters, selectedId: valid.companionId }),
  ]);
  if (result.rowsAffected !== 3) throw new Error('Setup has already changed. Reopen Studio to continue.');
  return profile;
}
