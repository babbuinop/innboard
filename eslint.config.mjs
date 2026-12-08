import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/**
 * Dependency rules (ARCHITECTURE §8). The direction is Presentation → Application → Domain, with
 * Infrastructure implementing application ports. A boundary is a lint error, not a convention.
 */
const FRAMEWORKS = ['fastify', '@fastify/static', 'socket.io', 'socket.io-client', 'pino'];
const DATABASE = ['better-sqlite3', 'drizzle-orm', 'drizzle-kit'];
const UI = ['react', 'react-dom', 'react-i18next', 'electron'];

function ban(modules, message) {
  return {
    paths: modules.map((name) => ({ name, message })),
    patterns: modules.map((name) => ({ group: [`${name}/*`], message })),
  };
}

// A later `no-restricted-imports` entry REPLACES an earlier one for the same file, so every file
// group below gets exactly one call that carries all of its bans. Use `ignores` to keep groups disjoint.
function restrict(files, ...groups) {
  const { ignores, bans } = groups[0]?.ignores
    ? { ignores: groups[0].ignores, bans: groups.slice(1) }
    : { ignores: [], bans: groups };
  return {
    files,
    ignores,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: bans.flatMap((g) => g.paths),
          patterns: bans.flatMap((g) => g.patterns),
        },
      ],
    },
  };
}

const ws = (...names) => names.map((n) => `@innboard/${n}`);

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '**/coverage/**',
      'packages/database/migrations/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },

  // Environments
  {
    files: [
      'apps/server/**',
      'apps/desktop/electron/**',
      'apps/desktop/test/**',
      'apps/desktop/scripts/**',
      'apps/*/vite.config.ts',
      'apps/*/tsup.config.ts',
      'packages/database/**',
      'packages/test-utils/**',
      'packages/drawing/**',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: [
      'apps/table-web/src/**',
      'apps/table-web/test/**',
      'apps/desktop/renderer/**',
      'packages/ui/**',
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['apps/desktop/electron/main.ts', 'apps/desktop/scripts/**', 'apps/server/src/main.ts'],
    rules: { 'no-console': 'off' },
  },

  // React
  {
    files: [
      'apps/table-web/src/**/*.{ts,tsx}',
      'apps/table-web/test/**/*.{ts,tsx}',
      'apps/desktop/renderer/**/*.{ts,tsx}',
      'packages/ui/**/*.{ts,tsx}',
    ],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },

  // Tests may use non-null assertions and unused helpers freely.
  {
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off', 'no-console': 'off' },
  },

  // --- Layer boundaries -------------------------------------------------------------------------
  // 1. The domain depends on nothing but itself.
  restrict(
    ['packages/domain/**'],
    ban(
      [...FRAMEWORKS, ...DATABASE, ...UI, 'zod', 'i18next'],
      'The domain layer must not depend on frameworks, storage or UI (ARCHITECTURE §6.1).',
    ),
    ban(
      ws(
        'application',
        'contracts',
        'database',
        'server',
        'ui',
        'i18n',
        'map-engine',
        'client',
        'drawing',
      ),
      'The domain layer must not import other layers.',
    ),
  ),
  // 2. The application layer sees the domain only: no HTTP, sockets, storage, UI or transport contracts.
  restrict(
    ['packages/application/**'],
    ban(
      [...FRAMEWORKS, ...DATABASE, ...UI],
      'Application services must not depend on HTTP, Socket.IO, storage or UI (ARCHITECTURE §8 rule 2).',
    ),
    ban(
      ws('contracts', 'database', 'server', 'ui', 'i18n', 'client', 'drawing'),
      'The application layer depends on the domain only.',
    ),
  ),
  // 3. Contracts are transport shapes shared by everyone: domain and zod only.
  restrict(
    ['packages/contracts/**'],
    ban([...FRAMEWORKS, ...DATABASE, ...UI], 'Contracts are plain schemas.'),
    ban(
      ws('application', 'database', 'server', 'ui', 'client', 'drawing'),
      'Contracts may depend on the domain only.',
    ),
  ),
  // 4. Infrastructure implements application ports; it never reaches into presentation.
  restrict(
    ['packages/database/**'],
    ban([...FRAMEWORKS, ...UI], 'Persistence must not depend on HTTP or UI.'),
    ban(
      ws('server', 'ui', 'contracts', 'i18n', 'client', 'drawing'),
      'Persistence implements application ports and uses the domain only.',
    ),
  ),
  // The drawing package runs campaign pack code in the server: plain Node, and none of the layers around it.
  restrict(
    ['packages/drawing/**'],
    ban(
      [...FRAMEWORKS, ...DATABASE, ...UI],
      'The drawing package is plain Node: no frameworks, storage or UI.',
    ),
    ban(
      ws('application', 'contracts', 'database', 'server', 'ui', 'i18n', 'map-engine', 'client'),
      'The drawing package depends on nothing of the application (ADR-032).',
    ),
  ),
  // 5. Controllers go through application services, never the database (ARCHITECTURE §8 rule 3).
  restrict(
    ['apps/server/src/routes/**'],
    ban(
      [...DATABASE, '@innboard/database', ...UI, '@innboard/ui'],
      'Controllers call application services, not repositories, and the server has no UI (ARCHITECTURE §8 rule 3).',
    ),
  ),
  // The rest of the server may use the database (it wires the composition root) but has no UI.
  restrict(
    ['apps/server/src/**', 'apps/server/test/**'],
    { ignores: ['apps/server/src/routes/**'] },
    ban([...UI, '@innboard/ui', '@innboard/client'], 'The server has no UI.'),
  ),
  // 6. Frontends consume shared contracts, not backend internals (ARCHITECTURE §8 rule 5).
  restrict(
    ['apps/desktop/renderer/**', 'packages/ui/**', 'packages/i18n/**'],
    ban(
      [...FRAMEWORKS, ...DATABASE, 'electron'],
      'Frontends must not import backend or Electron internals.',
    ),
    ban(
      ws('server', 'database', 'application', 'drawing'),
      'Frontends consume contracts, not backend internals (ARCHITECTURE §8 rule 5). Pack code and its drawing toolkit are server-only (ADR-032).',
    ),
  ),
  // The shared client talks to the server over the network only: it may use socket.io-client, never the backend.
  restrict(
    ['packages/client/**'],
    ban(
      [
        'fastify',
        '@fastify/static',
        'socket.io',
        'pino',
        ...DATABASE,
        'electron',
        ...UI.filter((m) => m !== 'electron'),
      ],
      'The client package is plain TypeScript for the browser: no backend, no Electron, no React.',
    ),
    ban(
      ws('server', 'database', 'application', 'ui', 'drawing'),
      'The client consumes contracts, not backend internals. Pack code and its drawing toolkit are server-only (ADR-032).',
    ),
  ),
  // 7. Browser devices additionally stay free of the privileged desktop context (ARCHITECTURE §14).
  restrict(
    ['apps/table-web/src/**', 'apps/table-web/test/**'],
    ban(
      [...FRAMEWORKS, ...DATABASE, 'electron'],
      'Frontends must not import backend or Electron internals.',
    ),
    ban(
      [...ws('server', 'database', 'application', 'desktop', 'drawing')],
      'Browser devices consume contracts only, and never the desktop context or the server-only drawing package (ARCHITECTURE §8 rule 5, §14, ADR-032).',
    ),
  ),

  // 8. Tablet, TV and phones are on plain HTTP, which is not a secure context: these APIs are missing
  // or throw there (ADR-015). `crypto.randomUUID()` works on 127.0.0.1 and breaks at the table.
  {
    files: [
      'apps/table-web/src/**',
      'apps/table-web/test/**',
      'packages/client/src/**',
      'packages/client/test/**',
      'packages/ui/src/**',
      'packages/ui/test/**',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='randomUUID']",
          message:
            'crypto.randomUUID is not available over plain HTTP (not a secure context). Ask the server for identifiers.',
        },
        {
          selector:
            "MemberExpression[object.name='navigator'][property.name=/^(clipboard|wakeLock|serviceWorker|mediaDevices|geolocation)$/]",
          message:
            'This navigator API needs a secure context, and the table devices are on plain HTTP (ADR-015).',
        },
        {
          selector:
            "MemberExpression[object.property.name='navigator'][property.name=/^(clipboard|wakeLock|serviceWorker|mediaDevices|geolocation)$/]",
          message:
            'This navigator API needs a secure context, and the table devices are on plain HTTP (ADR-015).',
        },
      ],
    },
  },
);
