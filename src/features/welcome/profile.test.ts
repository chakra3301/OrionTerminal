// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { beforeEach, expect, it, vi } from 'vitest';
import { parseWelcomeChoice, saveWelcomeProfile } from './profile';

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('@/lib/db', () => ({ getDb: async () => ({ execute: mocks.execute }) }));
beforeEach(() => { mocks.execute.mockReset(); });

it.each([null, {}, { name: '', companionId: 'rosie' }, { name: 'x'.repeat(25), companionId: 'rosie' }, { name: 'Luca\u0000', companionId: 'rosie' }, { name: 'Luca', companionId: '../evil' }])('rejects invalid completion payload %j', value => {
  expect(parseWelcomeChoice(value)).toBeNull();
});
it('accepts a trimmed Unicode name and drops extra fields', () => {
  expect(parseWelcomeChoice({ name: '  Lucía 星  ', companionId: 'jester', password: 'ignored' })).toEqual({ name: 'Lucía 星', companionId: 'jester' });
});

function sqlite(existing: Record<string, unknown>, fail = false) {
  mocks.execute.mockImplementation(async (sql: string, parameters: unknown[]) => {
    const result = JSON.parse(execFileSync('python3', ['-c', `import sys,json,sqlite3
x=json.load(sys.stdin);d=sqlite3.connect(':memory:')
d.execute('CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT NOT NULL)')
d.executemany('INSERT INTO app_state VALUES(?,?)',[(k,json.dumps(v)) for k,v in x['existing'].items()]);d.commit()
if x['fail']:d.execute("CREATE TRIGGER fail_gate BEFORE INSERT ON app_state WHEN NEW.key='auth.setupSkipped' BEGIN SELECT RAISE(ABORT,'disk failure'); END")
try:
 c=d.execute(x['sql'],{str(i+1):v for i,v in enumerate(x['parameters'])});d.commit();error=None;affected=c.rowcount
except Exception as e:
 d.rollback();error=str(e);affected=0
print(json.dumps({'error':error,'rowsAffected':affected,'state':{k:json.loads(v) for k,v in d.execute('SELECT key,value FROM app_state')}}))`], { input: JSON.stringify({ sql, parameters, existing, fail }), encoding: 'utf8' }));
    Object.assign(existing, result.state);
    if (result.error) throw new Error(result.error);
    return result;
  });
}

it('atomically stores the local profile, chosen companion and first-run marker in real SQLite', async () => {
  const state: Record<string, unknown> = { unrelated: { keep: true } }; sqlite(state);
  const custom = [{ id: 'custom-1', name: 'Mine', filePath: '/mine.glb', custom: true as const }];
  await saveWelcomeProfile({ name: '  Luca ', companionId: 'ang3l' }, { custom, showInApps: true });
  expect(state['welcome.profile']).toMatchObject({ version: 1, name: 'Luca', companionId: 'ang3l' });
  expect(state.characters).toEqual({ selectedId: 'ang3l', custom, showInApps: true });
  expect(state['auth.setupSkipped']).toBe(true);
  expect(state.unrelated).toEqual({ keep: true });
});
it.each(['auth.user', 'welcome.profile'])('cannot overwrite an existing %s', async key => {
  const state: Record<string, unknown> = { [key]: { owner: true }, characters: { selectedId: 'suki' } }; sqlite(state);
  await expect(saveWelcomeProfile({ name: 'Intruder', companionId: 'jester' }, { custom: [], showInApps: false })).rejects.toThrow('already changed');
  expect(state).toEqual({ [key]: { owner: true }, characters: { selectedId: 'suki' } });
});
it('rolls back all setup writes when the final gate write fails', async () => {
  const state: Record<string, unknown> = { characters: { selectedId: 'rosie' } }; sqlite(state, true);
  await expect(saveWelcomeProfile({ name: 'Luca', companionId: 'mxshy' }, { custom: [], showInApps: false })).rejects.toThrow('disk failure');
  expect(state).toEqual({ characters: { selectedId: 'rosie' } });
});
