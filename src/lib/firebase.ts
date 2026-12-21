import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, browserSessionPersistence, GoogleAuthProvider, initializeAuth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// No Firestore subscriptions, video library or social credentials on the server.
export const auth = initializeAuth(initializeApp(firebaseConfig), {
  persistence: browserSessionPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
