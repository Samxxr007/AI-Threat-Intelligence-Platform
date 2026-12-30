// src/services/threatService.ts
import {
  collection,
  addDoc,
  serverTimestamp,
  onSnapshot,
  query,
  orderBy,
  getDocs,
} from "firebase/firestore";
import { ref, set, onValue } from "firebase/database";
import { db, rtdb } from "../firebase";

export type Severity = "Low" | "Medium" | "High" | "Critical";

export interface Threat {
  id?: string;
  type: string;
  value: string;
  source: string;
  attributes?: Record<string, any>;
  score: number;
  severity: Severity;
  createdAt?: any;
}

export interface Incident {
  id?: string;
  title: string;
  description: string;
  severity: Severity;
  threatIds: string[];
  createdAt?: any;
}

export interface DashboardStats {
  totalThreats: number;
  totalIncidents: number;
  bySeverity: Record<Severity, number>;
}

export const classifySeverity = (score: number): Severity => {
  if (score < 25) return "Low";
  if (score < 50) return "Medium";
  if (score < 75) return "High";
  return "Critical";
};

// simple scoring example – you can tweak this logic
export const scoreThreat = (t: { type: string; attributes?: any }): number => {
  let base = 10;
  if (t.type === "ip") base += 20;
  if (t.type === "domain") base += 10;
  const text = JSON.stringify(t.attributes || {}).toLowerCase();
  if (text.includes("malware")) base += 40;
  return Math.min(base, 100);
};

// ---------- THREATS ----------

export const addThreat = async (data: {
  type: string;
  value: string;
  source: string;
  attributes?: Record<string, any>;
}) => {
  const score = scoreThreat(data);
  const severity = classifySeverity(score);

  const docRef = await addDoc(collection(db, "threats"), {
    ...data,
    score,
    severity,
    createdAt: serverTimestamp(),
  });

  // Push to RTDB liveAlerts if High or Critical
  if (severity === "High" || severity === "Critical") {
    const alertRef = ref(rtdb, `liveAlerts/${docRef.id}`);
    await set(alertRef, {
      message: `New ${severity} threat: ${data.value}`,
      severity,
      threatId: docRef.id,
      createdAt: Date.now(),
    });
  }

  return docRef.id;
};

export const subscribeThreats = (
  cb: (threats: Threat[]) => void
): (() => void) => {
  const q = query(collection(db, "threats"), orderBy("createdAt", "desc"));
  const unsub = onSnapshot(q, (snap) => {
    const list: Threat[] = [];
    snap.forEach((doc) => {
      const data = doc.data() as any;
      list.push({ id: doc.id, ...(data as Threat) });
    });
    cb(list);
  });
  return unsub;
};

// ---------- LIVE ALERTS (RTDB) ----------

export const subscribeLiveAlerts = (
  cb: (alerts: any[]) => void
): (() => void) => {
  const alertsRef = ref(rtdb, "liveAlerts");
  const off = onValue(alertsRef, (snap) => {
    const val = snap.val() || {};
    const list = Object.keys(val).map((k) => ({ id: k, ...val[k] }));
    cb(list.sort((a, b) => b.createdAt - a.createdAt));
  });
  return () => off();
};

// ---------- INCIDENTS ----------

export const subscribeIncidents = (
  cb: (incidents: Incident[]) => void
): (() => void) => {
  const q = query(collection(db, "incidents"), orderBy("createdAt", "desc"));
  const unsub = onSnapshot(q, (snap) => {
    const list: Incident[] = [];
    snap.forEach((doc) => {
      const data = doc.data() as any;
      list.push({ id: doc.id, ...(data as Incident) });
    });
    cb(list);
  });
  return unsub;
};

export const generateIncidentsFromThreats = async () => {
  console.log("[Incidents] Generating from threats...");

  const snap = await getDocs(collection(db, "threats"));
  const threats: (Threat & { id: string })[] = [];
  snap.forEach((doc) => {
    threats.push({ id: doc.id, ...(doc.data() as Threat) });
  });

  if (threats.length === 0) {
    console.log("[Incidents] No threats found, nothing to generate.");
    return;
  }

  // group by threat value
  const groups: Record<string, (Threat & { id: string })[]> = {};
  for (const t of threats) {
    if (!t.value) continue;
    if (!groups[t.value]) groups[t.value] = [];
    groups[t.value].push(t);
  }

  const incidentsCol = collection(db, "incidents");
  const severityRank: Record<Severity, number> = {
    Low: 1,
    Medium: 2,
    High: 3,
    Critical: 4,
  };

  for (const value of Object.keys(groups)) {
    const grp = groups[value];
    const threatIds = grp.map((g) => g.id);
    const maxSeverity = grp.reduce((acc, t) => {
      const s = t.severity || "Low";
      return severityRank[s] > severityRank[acc] ? s : acc;
    }, "Low" as Severity);

    console.log(
      `[Incidents] Creating incident for ${value} with ${grp.length} threats, severity=${maxSeverity}`
    );

    await addDoc(incidentsCol, {
      title: `Incident for ${value}`,
      description: `${grp.length} related threats for ${value}`,
      severity: maxSeverity,
      threatIds,
      createdAt: serverTimestamp(),
    });
  }

  console.log("[Incidents] Done generating.");
};


// test helper – add a dummy incident
export const createTestIncident = async () => {
  await addDoc(collection(db, "incidents"), {
    title: "Test Incident",
    description: "This is a test incident",
    severity: "High",
    threatIds: [],
    createdAt: serverTimestamp(),
  });
};

// ---------- DASHBOARD STATS ----------

export const getDashboardStats = async (): Promise<DashboardStats> => {
  const sevInit: Record<Severity, number> = {
    Low: 0,
    Medium: 0,
    High: 0,
    Critical: 0,
  };

  const threatsSnap = await getDocs(collection(db, "threats"));
  let totalThreats = 0;
  const bySeverity: Record<Severity, number> = { ...sevInit };

  threatsSnap.forEach((doc) => {
    totalThreats++;
    const data = doc.data() as Threat;
    if (data.severity && bySeverity[data.severity] !== undefined) {
      bySeverity[data.severity]++;
    }
  });

  const incidentsSnap = await getDocs(collection(db, "incidents"));
  let totalIncidents = 0;
  incidentsSnap.forEach(() => (totalIncidents++));

  return { totalThreats, totalIncidents, bySeverity };
};
