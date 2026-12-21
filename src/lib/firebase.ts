import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, browserLocalPersistence, GoogleAuthProvider, initializeAuth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Stay signed in on this device; no video library or social credentials are kept on the server.
export const auth = initializeAuth(initializeApp(firebaseConfig), {
  persistence: browserLocalPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
