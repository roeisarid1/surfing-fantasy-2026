/* ============================================================
   firebase.js — Firebase initialization & Firestore exports
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  writeBatch,
  Timestamp
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updatePassword,
  signOut
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDr6zMHMmV6eCooEuUIeyfWNxCvemKAzzU",
  authDomain: "surfing-fantasy.firebaseapp.com",
  projectId: "surfing-fantasy",
  storageBucket: "surfing-fantasy.firebasestorage.app",
  messagingSenderId: "574406425157",
  appId: "1:574406425157:web:6ea9184f82d209740d412c"
};

// Two separate sessions: a player (signed in with their PIN) and the admin.
// Signing in as admin never signs the player on this device out, and every
// admin write goes through adminDb, so the database rules see the admin.
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

const adminApp = initializeApp(firebaseConfig, 'admin');
export const adminDb = getFirestore(adminApp);
export const adminAuth = getAuth(adminApp);

// A throwaway session the admin uses to create a player's account (setting
// their first PIN) without touching either session above.
export function scratchAuth() {
  return getAuth(initializeApp(firebaseConfig, 'scratch-' + Date.now()));
}

export {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, query, where,
  serverTimestamp, writeBatch, Timestamp,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updatePassword, signOut
};
