import {useEffect,useRef,useState} from 'react';
import {auth} from '../lib/firebase';
import {PLATFORM_LABELS,type PlatformId} from '../types/autoport';
import type {SocialSession} from '../lib/socialPost';
export type {SocialSession};
export function SocialLogin({platform,session,save}:{platform:Exclude<PlatformId,'youtube'>;session?:SocialSession;save:(s?:SocialSession)=>void}){
  const [msg,setMsg]=useState('');
  const [busy,setBusy]=useState(false);
  const cleanup=useRef<(()=>void) | undefined>(undefined);
  useEffect(()=>()=>cleanup.current?.(),[]);
  async function connect(){
    if(busy)return;
    const popup=window.open('about:blank','_blank','popup,width=600,height=720');
    if(!popup)return setMsg('กรุณาอนุญาตป๊อปอัปใน Chrome');
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),600000);
    cleanup.current=()=>{ctrl.abort();popup.close()};
    setBusy(true);setMsg('');
    const post=async(step:string,body:object)=>{
      const token=await auth.currentUser?.getIdToken();
      const res=await fetch('/api/connect/'+platform+'/'+step,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:ctrl.signal});
      const data=await res.json();if(!res.ok)throw Error(data.error || 'เชื่อมไม่สำเร็จ');return data;
    };
    let poll=0;
    try{
      const {state,url}=await post('start',{});
      const code=await new Promise<string>((resolve,reject)=>{
        ctrl.signal.throwIfAborted();
        ctrl.signal.addEventListener('abort',()=>reject(Error('ยกเลิกการเชื่อมบัญชี')),{once:true});
        window.addEventListener('message',e=>{
          if(e.origin!==location.origin || e.source!==popup || e.data?.type!=='autoport:connect' || e.data.platform!==platform || e.data.state!==state)return;
          e.data.code ? resolve(e.data.code) : reject(Error('ยกเลิกการให้สิทธิ์'));
        },{signal:ctrl.signal});
        poll=window.setInterval(()=>{if(popup.closed)reject(Error('หน้าต่างเชื่อมบัญชีปิดแล้ว'))},800);
        popup.location.replace(url);
      });
      save(await post('finish',{state,code}));
    } catch(e){if(!ctrl.signal.aborted)setMsg(e instanceof Error?e.message:'เชื่อมไม่สำเร็จ');}
    finally{ctrl.abort();clearTimeout(timer);clearInterval(poll);popup.close();setBusy(false);}
  }
  return <section className="space-y-2">
    {session && session.expires>Date.now() && <p>บัญชีที่เชื่อม · {session.accountName}</p>}
    <button className="btn btn-ink w-full" disabled={busy} onClick={connect}>{busy?'กำลังเชื่อม…':'เชื่อม '+PLATFORM_LABELS[platform]}</button>
    {session && <button className="underline" onClick={()=>save()}>ถอดบัญชีออกจากแท็บนี้</button>}
    {msg && <p role="alert">{msg}</p>}
  </section>;
}
