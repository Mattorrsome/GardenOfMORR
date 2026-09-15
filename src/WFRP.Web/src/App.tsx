import { StatBlock } from './features/stat-block/StatBlock';
import { bandit } from './features/stat-block/__fixtures__/bandit';

/**
 * Placeholder shell for this story. Routing, the NPC Maker and the rest of
 * the surfaces arrive in later stories (12+) — this renders the one piece
 * of vocabulary this story delivers, against local fixture data only.
 */
export function App() {
  return (
    <main className="min-h-screen bg-parchment p-6">
      <StatBlock data={bandit} />
    </main>
  );
}
