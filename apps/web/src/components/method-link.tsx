import Link from 'next/link';
import { METHODOLOGY_PUBLIC } from '@/lib/site';

/**
 * The one line a page keeps where it used to explain its figures: a link to the methodology
 * section that defines them. Definitions and sources live on /methodology only. Renders nothing
 * while the methodology page is not public.
 */
export function MethodLink({
  anchor,
  children = 'How these figures are defined',
  className = '',
  inline = false,
}: {
  /** Section id on /methodology, e.g. "markets". */
  anchor: string;
  children?: React.ReactNode;
  className?: string;
  /** Just the link, to end a sentence the page already shows. */
  inline?: boolean;
}) {
  if (!METHODOLOGY_PUBLIC) return null;
  const link = (
    <Link
      href={`/methodology#${anchor}`}
      className="relative underline decoration-s3 underline-offset-2 transition-[color] duration-150 before:absolute before:-inset-x-2 before:-inset-y-3 hover:text-ink"
    >
      {children}
    </Link>
  );
  if (inline) return link;
  return <p className={`text-[13px] text-muted ${className}`}>{link}</p>;
}
