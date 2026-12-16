// مهمة التحديث الأسبوعي للنص القرآني (شرط ترخيص Quran Foundation).
// بتجيب النسخة الجديدة، تقارن البصمة، وبتسجل الفرق في quran_refresh_runs.
// التطبيق بيحتاج اعتماد من الإدارة، عشان ما يتغيرش النص تحت الشاشات من غير مراجعة.
import { openDb } from '../src/db/index.js';
import { refreshWeekly } from '../src/quran/adapter.js';

const db = await openDb();
try {
  const out = await refreshWeekly(db);
  console.log(JSON.stringify({ changed: out.changed, checksum: out.checksum, runId: Number(out.runId) }));
  if (out.changed) console.log('نسخة جديدة مستنية مراجعة — شوف جدول quran_refresh_runs.');
} finally {
  await db.close();
}
