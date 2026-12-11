import { ArrowLeft } from 'lucide-react';
import type { LegalPageKind } from './AuthScreen';

export function LegalPage({
  kind,
  onBack,
}: {
  kind: LegalPageKind;
  onBack: () => void;
}) {
  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs text-sky-400 hover:text-sky-300"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>กลับไปหน้าก่อนหน้า</span>
        </button>

        <article className="bg-[#111827] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-5 text-sm text-slate-300 leading-relaxed">
          {kind === 'privacy' && (
            <>
              <h1 className="font-display text-2xl font-bold text-slate-50">
                นโยบายความเป็นส่วนตัว (Privacy Policy)
              </h1>
              <p className="text-xs text-slate-400">ปรับปรุงล่าสุด: 11 ธันวาคม 2569 · Autoport</p>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">1. ข้อมูลที่เราจัดเก็บ</h2>
                <p>
                  Autoport จัดเก็บเฉพาะข้อมูลที่จำเป็นต่อการให้บริการ ได้แก่ อีเมลสำหรับยืนยันตัวตนผ่าน
                  Firebase Authentication, ไฟล์วิดีโอที่คุณอัปโหลดเข้าสู่ Firebase Storage ของบัญชีคุณเอง,
                  ข้อมูลงานตั้งเวลาโพสต์ และข้อมูลรับรองการเชื่อมต่อ API (Client ID, Client Secret,
                  Access Token และ Refresh Token)
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  2. การเข้ารหัสและความปลอดภัยของโทเค็น
                </h2>
                <p>
                  ข้อมูลลับทั้งหมด (Client Secret, Access Token, Refresh Token) ถูกเข้ารหัสด้วยมาตรฐาน
                  AES-256-GCM บนเซิร์ฟเวอร์ก่อนบันทึกลงฐานข้อมูล ไม่มีการส่งกลับไปยังเบราว์เซอร์
                  และไม่มีการพิมพ์ลงบันทึกการทำงานของระบบ (Log)
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  3. การใช้งาน API ของบุคคลที่สาม
                </h2>
                <p>
                  Autoport เชื่อมต่อกับ YouTube Data API v3, Facebook Graph API, Instagram Graph API
                  และ TikTok Content Posting API ตามสิทธิ์ที่คุณกดอนุญาตผ่านหน้าต่าง OAuth ทางการเท่านั้น
                  ไม่มีการขอเก็บรหัสผ่านบัญชีโซเชียลมีเดียของคุณ
                </p>
              </section>
            </>
          )}

          {kind === 'terms' && (
            <>
              <h1 className="font-display text-2xl font-bold text-slate-50">
                ข้อกำหนดการใช้งาน (Terms of Service)
              </h1>
              <p className="text-xs text-slate-400">ปรับปรุงล่าสุด: 11 ธันวาคม 2569 · Autoport</p>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">1. ขอบเขตการให้บริการ</h2>
                <p>
                  Autoport เป็นเครื่องมือช่วยจัดการและตั้งเวลาเผยแพร่วิดีโอไปยัง Facebook Pages,
                  Instagram Business/Creator Reels, YouTube และ TikTok ผ่าน API ทางการของแต่ละแพลตฟอร์ม
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  2. ความรับผิดชอบด้านเนื้อหาและลิขสิทธิ์
                </h2>
                <p>
                  ผู้ใช้งานต้องเป็นผู้ถือสิทธิ์หรือได้รับอนุญาตในวิดีโอ เสียงประกอบ และข้อความที่เผยแพร่
                  และต้องปฏิบัติตามหลักเกณฑ์ชุมชน รวมถึงข้อกำหนดเนื้อหาเชิงพาณิชย์ของแต่ละแพลตฟอร์ม
                  (เช่น การเปิดเผยเนื้อหาเชิงพาณิชย์และเงื่อนไขเพลงของ TikTok หรือการระบุเนื้อหาสำหรับเด็กบน YouTube)
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">3. ข้อจำกัดของแพลตฟอร์มภายนอก</h2>
                <p>
                  ความสำเร็จของการโพสต์ขึ้นอยู่กับโควตา สถานะบัญชี และความพร้อมใช้งานของ API ปลายทาง
                  ระบบมีกลไกป้องกันการโพสต์ซ้ำและการลองใหม่เมื่อเกิดข้อผิดพลาดชั่วคราว
                </p>
              </section>
            </>
          )}

          {kind === 'data-deletion' && (
            <>
              <h1 className="font-display text-2xl font-bold text-slate-50">
                วิธีการลบข้อมูลและยกเลิกการเชื่อมต่อ (Data Deletion Instructions)
              </h1>
              <p className="text-xs text-slate-400">
                สำหรับผู้ใช้งานและผู้ตรวจสอบสิทธิ์แอป Meta / Google / TikTok
              </p>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  ขั้นตอนที่ 1: ยกเลิกการเชื่อมต่อและลบ Token ใน Autoport
                </h2>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>เข้าสู่ระบบ Autoport ด้วยอีเมลของคุณ</li>
                  <li>ที่ Node ของแพลตฟอร์มที่ต้องการลบข้อมูล กดปุ่ม &quot;ยกเลิก&quot; (ยกเลิกเชื่อมต่อ)</li>
                  <li>ระบบจะล้าง Access Token, Refresh Token และ Page Token ที่เข้ารหัสไว้ออกจากฐานข้อมูลทันที</li>
                  <li>
                    หากต้องการลบไฟล์วิดีโอ ให้กดไอคอนถังขยะที่รายการวิดีโอใน Node วิดีโอ เพื่อลบทั้งไฟล์ใน
                    Firebase Storage และข้อมูลอ้างอิงใน Firestore
                  </li>
                </ol>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  ขั้นตอนที่ 2: เพิกถอนสิทธิ์จากฝั่งแพลตฟอร์มโดยตรง
                </h2>
                <ul className="list-disc list-inside space-y-1.5">
                  <li>
                    <strong>Facebook / Instagram:</strong> ไปที่ Settings &amp; Privacy &gt; Settings &gt;
                    Business Integrations (หรือ Apps and Websites) แล้วเลือก Remove แอป Autoport
                  </li>
                  <li>
                    <strong>YouTube / Google:</strong> ไปที่ myaccount.google.com/permissions
                    แล้วเลือกเพิกถอนการเข้าถึงของแอปที่คุณเชื่อมต่อไว้
                  </li>
                  <li>
                    <strong>TikTok:</strong> เปิดแอป TikTok &gt; Settings and privacy &gt; Security &gt;
                    Manage app permissions แล้วกด Remove
                  </li>
                </ul>
              </section>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
