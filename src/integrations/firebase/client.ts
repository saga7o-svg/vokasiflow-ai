import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import {
  initializeAppCheck,
  getToken,
  ReCaptchaV3Provider,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";

let _app: FirebaseApp | undefined;
let _auth: Auth | undefined;
let _appCheck: AppCheck | undefined;
let _emulatorConnected = false;

function getFirebaseConfig() {
  // Static dot notation ensures Vite inlines only explicit public keys and never the entire env object.
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const storageBucket = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET;
  const messagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;

  if (!apiKey || !projectId || !appId) {
    const missing = [
      ...(!apiKey ? ["VITE_FIREBASE_API_KEY"] : []),
      ...(!projectId ? ["VITE_FIREBASE_PROJECT_ID"] : []),
      ...(!appId ? ["VITE_FIREBASE_APP_ID"] : []),
    ];
    throw new Error(
      `Missing Firebase client environment variable(s): ${missing.join(", ")}. Please check your .env configuration.`,
    );
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
  };
}

export function getFirebaseApp(): FirebaseApp {
  if (_app) return _app;
  _app = getApps().length > 0 ? getApp() : initializeApp(getFirebaseConfig());
  return _app;
}

export function getFirebaseAppCheck(): AppCheck | null {
  if (typeof window === "undefined") return null;
  if (_appCheck) return _appCheck;

  const siteKey = (import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY ?? "").trim();
  if (!siteKey) return null;

  const providerMode = (import.meta.env.VITE_FIREBASE_APP_CHECK_PROVIDER ?? "")
    .trim()
    .toLowerCase();
  const provider =
    providerMode === "enterprise"
      ? new ReCaptchaEnterpriseProvider(siteKey)
      : new ReCaptchaV3Provider(siteKey);

  _appCheck = initializeAppCheck(getFirebaseApp(), {
    provider,
    isTokenAutoRefreshEnabled: true,
  });
  return _appCheck;
}

export async function getFirebaseAppCheckToken(): Promise<string | null> {
  const appCheck = getFirebaseAppCheck();
  if (!appCheck) return null;
  try {
    const result = await getToken(appCheck, false);
    return result.token || null;
  } catch {
    return null;
  }
}

export function getFirebaseAuth(): Auth {
  if (!_auth) {
    _auth = getAuth(getFirebaseApp());
  }
  if (
    !_emulatorConnected &&
    typeof window !== "undefined" &&
    import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true"
  ) {
    _emulatorConnected = true;
    connectAuthEmulator(_auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  return _auth;
}
