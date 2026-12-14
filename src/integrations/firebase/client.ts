import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";

let _app: FirebaseApp | undefined;
let _auth: Auth | undefined;
let _emulatorConnected = false;

function getFirebaseConfig() {
  const apiKey = import.meta.env["VITE_FIREBASE_API_KEY"];
  const authDomain = import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"];
  const projectId = import.meta.env["VITE_FIREBASE_PROJECT_ID"];
  const storageBucket = import.meta.env["VITE_FIREBASE_STORAGE_BUCKET"];
  const messagingSenderId = import.meta.env["VITE_FIREBASE_MESSAGING_SENDER_ID"];
  const appId = import.meta.env["VITE_FIREBASE_APP_ID"];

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

export function getFirebaseAuth(): Auth {
  if (!_auth) {
    _auth = getAuth(getFirebaseApp());
  }
  if (
    !_emulatorConnected &&
    typeof window !== "undefined" &&
    import.meta.env["VITE_USE_FIREBASE_EMULATOR"] === "true"
  ) {
    _emulatorConnected = true;
    connectAuthEmulator(_auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  return _auth;
}
