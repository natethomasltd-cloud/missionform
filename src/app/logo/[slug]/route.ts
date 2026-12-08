import { withUser } from '@/lib/db';
import { getSession } from '@/lib/session';

// A church's logo (MF-018), served only to its own members: the query runs as the signed-in person, so row-level
// security decides. Raster images only; the database refuses anything else.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await getSession();
  if (!session || !/^[a-z0-9-]{3,40}$/.test(slug)) return new Response(null, { status: 404 });
  const [logo] = await withUser(session, (q) => q<{ mime: string; bytes: Buffer; at: string }>(
    `select l.mime, l.bytes, l.at::text from church_logos l join churches c on c.id = l.church_id where c.slug = $1`, [slug]));
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: { 'content-type': logo.mime, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" },
  });
}
