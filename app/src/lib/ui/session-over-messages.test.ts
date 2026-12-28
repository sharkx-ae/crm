import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// A save whose answer is the 401 that ends the session says nothing either (M23-50): `isStale` alone lets its toast or
// alert through, over the sign-in page. Only what shows an answer inside its own screen may use `isStale`.
it('no screen asks only for a dropped answer before it tells a failure', () => {
  const users = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
    .filter((f) => /\bisStale\(/.test(readFileSync(`src/${f}`, 'utf8')));
  expect(users.sort()).toEqual([
    'app/settings/stages.tsx',
    'app/setup-fields.tsx', // loading the forms: shown in the screen
    'app/setup-webhook.tsx',
    'components/states/error-state.tsx',
    'lib/api/error-message.ts',
    'lib/api/error.ts',
    'lib/data/use-board.ts',
    'lib/data/use-kept-resource.ts',
    'lib/data/use-paged-list.ts',
    'lib/data/use-resource.ts',
    'lib/import/run.ts',
    'lib/session/start-check.ts',
  ]);
});
