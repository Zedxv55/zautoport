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
    <div className="min-h-dvh bg-mist text-ink p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 btn btn-ink btn-sm"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>กลับไปหน้าก่อนหน้า</span>
        </button>

        <article className="sheet p-6 sm:p-8 space-y-5 text-base text-muted leading-relaxed">
          {kind === 'privacy' && <>
            <h1 className="text-2xl text-ink">ความเป็นส่วนตัวใน zautoport</h1>
            <p>zautoport ใช้ Firebase Authentication สำหรับยืนยันบัญชี Google หรืออีเมลของคุณ
              ข้อมูลบัญชีที่ใช้เข้าสู่ระบบอยู่กับผู้ให้บริการ ส่วนการเข้าสู่ระบบและบัญชีโซเชียลที่เชื่อมไว้จะถูกจำในเบราว์เซอร์ของเครื่องนี้ แยกตามอีเมล</p>
            <p>เมื่อเลือกคลิปจากเครื่องหรือ Zbackup วิดีโอ ข้อความ แบบร่าง และประวัติรอบนี้จะอยู่ในหน่วยความจำของแท็บ
              รีเฟรช ปิดแท็บ หรือออกจากระบบเพื่อล้างคลิปและข้อความรอบนี้ (บัญชีที่เชื่อมไว้ยังจำอยู่จนกว่าจะกดถอดหรือสิทธิ์หมดอายุ) ไฟล์ต้นฉบับยังอยู่ที่เดิม</p>
            <p>เมื่อเชื่อม YouTube ระบบขอสิทธิ์อ่านข้อมูลช่องและอัปโหลดวิดีโอจาก Google
              โดยเก็บสิทธิ์ชั่วคราว (ประมาณ 1 ชั่วโมง) ในเบราว์เซอร์ของเครื่องนี้ เมื่อคุณยืนยันจึงส่งคลิป ข้อความ และการตั้งค่าตรงไป YouTube
              รวมถึงกรณีตั้งเวลาเผยแพร่ คลิปจะถูกส่งทันทีและ YouTube เป็นผู้จัดเวลาเผยแพร่</p>
            <p>ระบบไม่ส่งคลิปใหม่หรือสิทธิ์ YouTube ไปเก็บใน Firebase Storage หรือฐานข้อมูลงานโพสต์ของ zautoport</p>
            <p>เมื่อเชื่อม Facebook, Instagram หรือ TikTok ระบบอ่านชื่อบัญชี รหัสบัญชี และเพจที่คุณจัดการ
              สิทธิ์ถูกเข้ารหัสและเก็บไว้ในเบราว์เซอร์ของเครื่องนี้เท่านั้น คลิปส่งตรงจากเบราว์เซอร์ไป Facebook และ TikTok
              ส่วน Instagram ส่งผ่านเซิร์ฟเวอร์ของเราเป็นชิ้นโดยไม่บันทึกไว้</p>
            <p>ผู้ดูแลระบบเท่านั้นที่เลือกให้เซิร์ฟเวอร์เก็บคลิปที่ตั้งเวลาไว้ชั่วคราวและสิทธิ์บัญชีแบบเข้ารหัสเพื่อโพสต์ตามเวลาได้ ข้อมูลเหล่านี้ถูกลบหลังโพสต์ เมื่อยกเลิก หรือเมื่อถอดบัญชี ผู้ใช้ทั่วไปไม่ใช้ส่วนนี้</p>
            <p>เราวัดความเร็วของหน้าเว็บด้วย Vercel Speed Insights ซึ่งเก็บตัวเลขความเร็ว (เช่น เวลาแสดงผล) ประเภทอุปกรณ์ และประเทศแบบรวม ไม่ใช้คุกกี้และไม่เก็บข้อมูลบัญชีหรือเนื้อหาของคุณ</p>
            <p>ขอเข้าถึง แก้ไข หรือลบข้อมูลได้ที่
              <a className="underline" href="https://github.com/Zedxv55/zautoport/issues" target="_blank" rel="noreferrer"> ช่องทางติดต่อผู้ดูแล</a>
              (หน้าสาธารณะ ห้ามใส่ข้อมูลส่วนตัวหรือรหัสผ่าน)</p>
            <a className="underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">นโยบายความเป็นส่วนตัวของ Google</a>
          </>}
          {kind === 'terms' && <>
            <h1 className="text-2xl text-ink">ข้อกำหนดการใช้งาน</h1>
            <p>เผยแพร่เฉพาะเนื้อหาที่คุณมีสิทธิ์ใช้ ตรวจชื่อช่อง การมองเห็น และการระบุเนื้อหาสำหรับเด็กก่อนยืนยัน
              การรับไฟล์สำเร็จยังต้องผ่านการประมวลผลและการตรวจสอบของแพลตฟอร์ม</p>
            <p>zautoport ใช้ YouTube API Services เมื่อใช้บริการนี้คุณตกลงปฏิบัติตาม
              <a className="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">ข้อกำหนดของ YouTube</a>
              เมื่อโพสต์ไป Facebook, Instagram หรือ TikTok คุณตกลงปฏิบัติตามข้อกำหนดของแพลตฟอร์มนั้น</p>
          </>}
          {kind === 'data-deletion' && <>
            <h1 className="text-2xl text-ink">ล้างข้อมูลและถอนสิทธิ์</h1>
            <p>ออกจากระบบเพื่อล้างคลิปและข้อความในแท็บนี้ กดถอดบัญชีเพื่อล้างสิทธิ์ที่ zautoport จำไว้ในเครื่องนี้
              หากต้องการถอนการอนุญาตจาก Google ให้ไปที่
              <a className="underline" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer"> การเชื่อมต่อในบัญชี Google</a></p>
            <p>จัดการหรือลบวิดีโอที่อัปโหลดแล้วใน YouTube Studio ต้นฉบับใน Zbackup และข้อมูลที่เคยบันทึกในระบบรุ่นก่อน
              ไม่ถูกลบเมื่อปิดแท็บหรือลงชื่อออก</p>
          </>}
        </article>
      </div>
    </div>
  );
}
