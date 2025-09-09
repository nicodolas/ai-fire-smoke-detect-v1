import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
// import serviceAccount from "../serviceAccountKey.json" assert { type: "json" };
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
const app = initializeApp({
  credential: cert(serviceAccount),
});

const auth = getAuth(app);
const firestore = getFirestore(app);

export default {
  auth,
  firestore,
};
