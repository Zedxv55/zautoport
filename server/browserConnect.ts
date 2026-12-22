import { randomBytes } from 'node:crypto';
import type { Express } from 'express';
import { encryptSecret, decryptSecret } from './crypto.ts';
import { verifyFirebaseBearerToken } from './firebaseAdmin.ts';
import { buildAuthorizeUrl, exchangeCodeAndFetchProfile, generatePkcePair } from './oauth.ts';
import { exchangeInstagramCode, instagramAuthorizeUrl } from './instagramViaFacebook.ts';

export const providers = ['facebook','instagram','tiktok'] as const;
type Provider = typeof providers[number];
function valid(p: string): p is Provider { return providers.some(name => name === p); }
const instagramConfig = () => process.env.AUTOPORT_INSTAGRAM_CONFIG_ID?.trim();
export function providerKeys(p: Provider) {
  // Instagram signs in through the Facebook app.
  const prefix = 'AUTOPORT_' + (p === 'instagram' && instagramConfig() ? 'FACEBOOK' : p.toUpperCase());
  const id = process.env[prefix + '_CLIENT_ID']?.trim();
  const secret = process.env[prefix + '_CLIENT_SECRET']?.trim();
  return id && secret && process.env.ENCRYPTION_KEY ? {id,secret} : undefined;
}
export function registerBrowserConnect(app: Express) {
  app.get('/api/connect/status', (_,res) => {
    res.set('Cache-Control','no-store').json(Object.fromEntries(providers.map(p=>[p,!!providerKeys(p)])));
  });
  app.post('/api/connect/:platform/:step', async (req,res) => {
    res.set('Cache-Control','no-store');
    const p = String(req.params.platform);
    if (!valid(p)) return void res.sendStatus(404);
    const keys = providerKeys(p);
    if (!keys) return void res.status(503).json({error:'ผู้ดูแลยังไม่ได้เปิดการเชื่อม ' + p + ' ใช้เครื่องมือโพสต์ได้จากการตั้งค่า'});
    let uid: string;
    try { uid = (await verifyFirebaseBearerToken(req.headers.authorization)).uid; }
    catch { return void res.status(401).json({error:'กรุณาเข้าสู่ระบบอีกครั้ง'}); }
    const cookie = 'autoport_connect_' + p;
    const opts = {httpOnly:true,secure:true,sameSite:'lax' as const,path:'/api/connect/'+p};
    try {
      if (req.params.step === 'start') {
        const state = 'tab.'+randomBytes(32).toString('hex');
        const pkce = p === 'tiktok' ? generatePkcePair() : undefined;
        const ticket = encryptSecret(JSON.stringify({state,p,uid,expires:Date.now()+600000,verifier:pkce?.codeVerifier}));
        res.cookie(cookie,ticket,{...opts,maxAge:600000});
        const igConfig = p === 'instagram' ? instagramConfig() : undefined;
        const url = new URL(igConfig ? instagramAuthorizeUrl(keys.id,igConfig,state) : buildAuthorizeUrl(p,keys.id,state,pkce?.codeChallenge));
        // Facebook Login for Business takes its permissions from a saved configuration, not from scope.
        const configId = process.env.AUTOPORT_FACEBOOK_CONFIG_ID?.trim();
        if (p === 'facebook' && configId) { url.searchParams.delete('scope'); url.searchParams.set('config_id', configId); }
        return void res.json({state,url:url.toString()});
      }
      if (req.params.step !== 'finish') return void res.sendStatus(404);
      const ticket = JSON.parse(decryptSecret(req.cookies[cookie] || ''));
      if (ticket.uid !== uid || ticket.p !== p || ticket.expires <= Date.now() || ticket.state !== req.body.state || typeof req.body.code !== 'string' || !req.body.code) throw Error();
      res.clearCookie(cookie,opts);
      const result = p === 'instagram' && instagramConfig()
        ? await exchangeInstagramCode(req.body.code,keys.id,keys.secret)
        : await exchangeCodeAndFetchProfile(p,req.body.code,keys.id,keys.secret,ticket.verifier);
      if (!result.accountId) throw Error();
      const session = encryptSecret(JSON.stringify({uid,p,expires:result.expiresAtMs,token:result.accessToken,accountId:result.accountId,pageTokens:result.pageTokens,r:result.refreshToken||undefined,rx:result.refreshExpiresAtMs}));
      res.json({session,accountName:result.accountName,accountId:result.accountId,accountAvatar:result.accountAvatar,expires:result.expiresAtMs,renewUntil:result.refreshToken?result.refreshExpiresAtMs:undefined,
        pages:result.pages,selectedPageId:result.pages.length===1?result.pages[0].id:'',creatorInfo:result.creatorInfo});
    } catch (e) {
      // Show what the platform said; it names the fix (wrong secret, missing permission).
      const reason = e instanceof Error && e.message ? ' (' + e.message.slice(0,200) + ')' : '';
      res.status(400).json({error:'เชื่อมบัญชีไม่สำเร็จ กรุณาตรวจสิทธิ์และลองใหม่' + reason});
    }
  });
  app.get('/auth/callback/:platform',(req,res,next)=>{
    const state = req.query.state;
    if (typeof state !== 'string' || !/^tab\.[0-9a-f]{64}$/.test(state) || !valid(String(req.params.platform))) return next();
    const data = JSON.stringify({type:'autoport:connect',platform:req.params.platform,state,code:typeof req.query.code==='string'?req.query.code:''}).replace(/</g,'\\u003c');
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).type('html').send('<meta charset="utf-8"><p>กลับไปที่แท็บ Autoport เพื่อดูผลการเชื่อมบัญชี</p><script>var d='+data+';try{new BroadcastChannel("zautoport-connect").postMessage(d)}catch(e){}if(window.opener){window.opener.postMessage(d,location.origin)}window.close()</script>');
  });
}
