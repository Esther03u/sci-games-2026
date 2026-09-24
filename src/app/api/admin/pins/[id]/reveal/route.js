import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/resolveActor';
import { createAuditLog } from '@/lib/audit';
import { decryptPin } from '@/lib/auth/pinCrypto';
import { rateLimit } from '@/lib/rate-limit';
import { badRequest, notFound, isUuid } from '@/lib/api/scoring';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

// POST /api/admin/pins/[id]/reveal — show a referee PIN again (any super_admin,
// decision 24 ก.ย.). Every reveal is written to audit_logs as `reveal_pin`
// (who and which PIN — never the number). POST so nothing caches or
// prefetches it; the response is marked no-store as well.
export async function POST(_request, { params }) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) return badRequest('id ไม่ถูกต้อง');

  const rl = await rateLimit({
    key: `pin-reveal:${guard.actor.adminUserId}`,
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.success) {
    return NextResponse.json(
      { success: false, error_code: 'RATE_LIMITED', message: 'เปิดดู PIN บ่อยเกินไป กรุณารอสักครู่' },
      { status: 429, headers: NO_STORE }
    );
  }

  const supabase = createAdminClient();
  const { data: row, error } = await supabase
    .from('sport_pins')
    .select('id, sport_id, label, pin_encrypted')
    .eq('id', id)
    .maybeSingle();
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  if (!row) return notFound('ไม่พบ PIN นี้');
  if (!row.pin_encrypted) {
    return NextResponse.json(
      {
        success: false,
        error_code: 'PIN_NOT_STORED',
        message: 'PIN นี้สร้างก่อนเปิดใช้การดูซ้ำ — ถ้าลืม ให้ปิดอันเดิมแล้วสร้างใหม่',
      },
      { status: 409, headers: NO_STORE }
    );
  }

  let pin;
  try {
    pin = decryptPin(row.pin_encrypted);
  } catch (err) {
    console.error('PIN reveal failed:', err.message);
    return NextResponse.json(
      {
        success: false,
        error_code: 'PIN_DECRYPT_FAILED',
        message: 'ถอดรหัส PIN ไม่ได้ (คีย์เข้ารหัสไม่ตรง) — ให้ปิดอันเดิมแล้วสร้างใหม่',
      },
      { status: 500, headers: NO_STORE }
    );
  }

  await createAuditLog({
    adminUserId: guard.actor.adminUserId,
    action: 'reveal_pin',
    targetType: 'sport_pins',
    targetId: row.id,
    newValues: { label: row.label, sport_id: row.sport_id },
  });

  return NextResponse.json(
    { success: true, data: { id: row.id, sport_id: row.sport_id, label: row.label, pin } },
    { headers: NO_STORE }
  );
}
