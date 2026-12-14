const STALE_AFTER_MS = 6 * 3_600_000;

const utcStamp = (iso: string) => {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
};

/**
 * Quiet notice for frozen Morpho data. Renders nothing while the snapshot is under 6 hours old.
 * Pass `u.morphoFetchedAt` and `u.now`.
 */
export function MorphoStaleNotice({
  fetchedAt,
  now,
  className = '',
}: {
  fetchedAt: string | null | undefined;
  now: number;
  className?: string;
}) {
  if (!fetchedAt) return null;
  const at = new Date(fetchedAt).getTime();
  if (Number.isNaN(at) || now - at < STALE_AFTER_MS) return null;
  return (
    <p className={`text-[13px] leading-snug text-stale ${className}`} role="status">
      Morpho data is from {utcStamp(fetchedAt)}: the Morpho API is not answering our indexer, so
      Morpho vaults and markets show that snapshot.
    </p>
  );
}
