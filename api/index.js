// Keep the function entry plain Node ESM, separate from the browser's Vite build.
export default async function handler(req, res) {
  let api;
  try {
    api = (await import('../build/autoport.mjs')).default;
  } catch (error) {
    // Never echo exception messages, paths, or environment variables in HTTP responses.
    const reason = ['autoport.mjs', 'firebase-admin', '@google-cloud/firestore',
      '@google-cloud/storage', 'express', 'cookie-parser', 'dotenv']
      .find(name => error.message?.includes(name));
    console.error('Autoport startup', error.code, reason);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Autoport API unavailable',
      component: reason || 'runtime', code: error.code || 'STARTUP' }));
    return;
  }
  return api(req, res);
}
