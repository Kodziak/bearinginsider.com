import { llmsFullTxt, TEXT_HEADERS } from '@/lib/api/llms';

export function GET() {
  return new Response(llmsFullTxt(), { headers: TEXT_HEADERS });
}
