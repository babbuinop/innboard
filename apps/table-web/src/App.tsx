import { useMemo } from 'react';
import { viewFromPath } from './router.js';
import { JoinView } from './views/JoinView.js';
import { TableViewScreen } from './views/TableViewScreen.js';

/** One shell for every device class (ADR-020): the path says which view this page wants. */
export function App() {
  const view = useMemo(() => viewFromPath(window.location.pathname), []);
  const token = useMemo(() => new URLSearchParams(window.location.search).get('t'), []);

  if (view === 'join') {
    return (
      <JoinView
        token={token}
        // The token is a secret in the address bar: remove it as soon as it has been read.
        onTokenUsed={() => window.history.replaceState(null, '', window.location.pathname)}
      />
    );
  }
  return <TableViewScreen view={view} />;
}
