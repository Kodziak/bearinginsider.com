import { encodeLink } from '@/lib/strategy/codec';
import type { Strategy } from '@/lib/strategy/model';

/** Puts the share link of a plan on the clipboard; false when the reader has to copy it by hand. */
export async function copyLink(s: Strategy): Promise<boolean> {
  const url = `${window.location.origin}/strategies#${encodeLink(s)}`;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    // No clipboard (an older browser, or the page is not focused): let the reader copy by hand.
    window.prompt('Copy this link', url);
    return false;
  }
}
