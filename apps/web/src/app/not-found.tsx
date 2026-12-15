import { NotFoundCard } from '@/components/not-found-card';
import { AppShell } from '@/components/shell/app-shell';

/** URLs no route matches: they have no layout of their own, so the shell is added here. */
export default function NotFound() {
  return (
    <AppShell>
      <NotFoundCard />
    </AppShell>
  );
}
