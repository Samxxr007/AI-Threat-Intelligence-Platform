import React, { useEffect, useState } from "react";
import "./App.css";
import {
  addThreat,
  subscribeThreats,
  subscribeLiveAlerts,
  subscribeIncidents,
  generateIncidentsFromThreats,
  getDashboardStats,
  Threat,
  Incident,
  DashboardStats,
} from "./services/threatService";

type Tab = "threats" | "incidents" | "dashboard";

function App() {
  const [tab, setTab] = useState<Tab>("threats");

  const [type, setType] = useState("ip");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("manual");

  const [threats, setThreats] = useState<Threat[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);

  const [loadingAdd, setLoadingAdd] = useState(false);
  const [loadingIncidents, setLoadingIncidents] = useState(false);
  const [loadingUpload, setLoadingUpload] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);

  // subscribe to threats
  useEffect(() => {
    const unsub = subscribeThreats(setThreats);
    return () => unsub();
  }, []);

  // subscribe to RTDB alerts
  useEffect(() => {
    const unsub = subscribeLiveAlerts(setAlerts);
    return () => unsub();
  }, []);

  // subscribe to incidents
  useEffect(() => {
    const unsub = subscribeIncidents(setIncidents);
    return () => unsub();
  }, []);

  // refresh stats when dashboard tab opened
  useEffect(() => {
    if (tab === "dashboard") {
      refreshStats();
    }
  }, [tab]);

  const refreshStats = async () => {
    setLoadingStats(true);
    try {
      const s = await getDashboardStats();
      setStats(s);
    } catch (e: any) {
      alert("Failed to load stats: " + e.message);
    } finally {
      setLoadingStats(false);
    }
  };

  const handleAddThreat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setLoadingAdd(true);
    try {
      await addThreat({
        type,
        value,
        source,
        attributes: { note: "Added from React UI" },
      });
      setValue("");
    } catch (err: any) {
      alert("Failed to add threat: " + err.message);
    } finally {
      setLoadingAdd(false);
    }
  };

  // ---- FILE UPLOAD (CSV / JSON) ----
  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoadingUpload(true);
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();

      if (lower.endsWith(".csv")) {
        await ingestCsvText(text);
      } else if (lower.endsWith(".json")) {
        await ingestJsonText(text);
      } else {
        alert("Please upload a .csv or .json file.");
      }
      e.target.value = "";
    } catch (err: any) {
      alert("Failed to ingest file: " + err.message);
    } finally {
      setLoadingUpload(false);
    }
  };

  const ingestCsvText = async (text: string) => {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return;
    const headers = lines[0].split(",").map((h) => h.trim());
    const rows = lines.slice(1);

    for (const line of rows) {
      if (!line.trim()) continue;
      const cols = line.split(",");
      const row: Record<string, string> = {};
      headers.forEach((h, i) => (row[h] = (cols[i] || "").trim()));
      await addThreat({
        type: row["type"] || "ip",
        value: row["value"] || "",
        source: row["source"] || "csv",
        attributes: row,
      });
    }
  };

  const ingestJsonText = async (text: string) => {
    const data = JSON.parse(text);
    let indicators: any[] = [];
    if (Array.isArray(data)) {
      indicators = data;
    } else if (Array.isArray(data.indicators)) {
      indicators = data.indicators;
    } else {
      throw new Error("JSON must be an array or { indicators: [...] }");
    }

    for (const ind of indicators) {
      await addThreat({
        type: ind.type || "ip",
        value: ind.value || "",
        source: ind.source || "json",
        attributes: ind,
      });
    }
  };

  const handleGenerateIncidents = async () => {
    setLoadingIncidents(true);
    try {
      await generateIncidentsFromThreats();
      alert("Incidents generated from existing threats.");
    } catch (e: any) {
      alert("Failed to generate incidents: " + e.message);
    } finally {
      setLoadingIncidents(false);
    }
  };

  // ---------- RENDER ----------

  return (
    <div className="App">
      <h1>AI Threat Intelligence System</h1>
      <div className="hero">
  <img src="/threat-hero.jpg" alt="Threat Intelligence" />
</div>

      {/* Tabs */}
      <div className="tabs">
        <button
          className={tab === "threats" ? "tab active" : "tab"}
          onClick={() => setTab("threats")}
        >
          Threats
        </button>
        <button
          className={tab === "incidents" ? "tab active" : "tab"}
          onClick={() => setTab("incidents")}
        >
          Incidents
        </button>
        <button
          className={tab === "dashboard" ? "tab active" : "tab"}
          onClick={() => setTab("dashboard")}
        >
          Dashboard
        </button>
      </div>

      {tab === "threats" && (
        <>
          <section className="card">
            <h2>Ingest Threat Indicator</h2>
            <form onSubmit={handleAddThreat} className="form-row">
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="ip">IP</option>
                <option value="domain">Domain</option>
                <option value="hash">Hash</option>
              </select>
              <input
                placeholder="Indicator value (e.g. 1.2.3.4)"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <input
                placeholder="Source"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
              <button type="submit" disabled={loadingAdd}>
                {loadingAdd ? "Adding..." : "Add Threat"}
              </button>
            </form>

            <div className="upload-row">
              <label className="upload-label">
                <span>Upload CSV / JSON:</span>
                <input
                  type="file"
                  accept=".csv,application/json"
                  onChange={handleFileUpload}
                />
              </label>
              {loadingUpload && <span>Processing file...</span>}
            </div>
          </section>

          <div className="grid">
            <section className="card">
              <h2>Threats (Firestore)</h2>
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Value</th>
                    <th>Source</th>
                    <th>Score</th>
                    <th>Severity</th>
                  </tr>
                </thead>
                <tbody>
                  {threats.map((t) => (
                    <tr
                      key={t.id}
                      className={
                        t.severity === "Critical"
                          ? "sev-critical"
                          : t.severity === "High"
                          ? "sev-high"
                          : t.severity === "Medium"
                          ? "sev-medium"
                          : "sev-low"
                      }
                    >
                      <td>{t.type}</td>
                      <td>{t.value}</td>
                      <td>{t.source}</td>
                      <td>{t.score}</td>
                      <td>{t.severity}</td>
                    </tr>
                  ))}
                  {threats.length === 0 && (
                    <tr>
                      <td colSpan={5}>No threats yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            <section className="card">
              <h2>Live Alerts (Realtime DB)</h2>
              <ul className="alert-list">
                {alerts.map((a) => (
                  <li
                    key={a.id}
                    className={
                      a.severity === "Critical"
                        ? "sev-critical"
                        : a.severity === "High"
                        ? "sev-high"
                        : "sev-medium"
                    }
                  >
                    <strong>{a.severity}</strong> — {a.message}
                  </li>
                ))}
                {alerts.length === 0 && <li>No alerts yet.</li>}
              </ul>
            </section>
          </div>
        </>
      )}

      {tab === "incidents" && (
        <section className="card">
          <div className="card-header-row">
            <h2>Incidents (Generated from Threats)</h2>
            <button
              onClick={handleGenerateIncidents}
              disabled={loadingIncidents}
            >
              {loadingIncidents ? "Generating..." : "Generate Incidents"}
            </button>
          </div>

          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Severity</th>
                <th>Threats</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr
                  key={i.id}
                  className={
                    i.severity === "Critical"
                      ? "sev-critical"
                      : i.severity === "High"
                      ? "sev-high"
                      : i.severity === "Medium"
                      ? "sev-medium"
                      : "sev-low"
                  }
                >
                  <td>{i.title}</td>
                  <td>{i.severity}</td>
                  <td>{i.threatIds?.length || 0}</td>
                  <td>{i.description}</td>
                </tr>
              ))}
              {incidents.length === 0 && (
                <tr>
                  <td colSpan={4}>No incidents yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {tab === "dashboard" && (
        <section className="card">
          <div className="card-header-row">
            <h2>Threat Intelligence Dashboard</h2>
            <button onClick={refreshStats} disabled={loadingStats}>
              {loadingStats ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {stats ? (
            <>
              <div className="stats-row">
                {/* Stacked severity chart */}
{(() => {
  const total = Math.max(
    1,
    stats.totalThreats || 0
  );
  const crit = (stats.bySeverity.Critical / total) * 100;
  const high = (stats.bySeverity.High / total) * 100;
  const med = (stats.bySeverity.Medium / total) * 100;
  const low = (stats.bySeverity.Low / total) * 100;

  return (
    <div className="card" style={{ marginTop: 12, padding: 12 }}>
      <h3>Severity Distribution</h3>
      <div className="stacked-bar">
        <div
          className="stacked-seg sev-critical"
          style={{ width: `${crit}%` }}
          title={`Critical: ${stats.bySeverity.Critical}`}
        />
        <div
          className="stacked-seg sev-high"
          style={{ width: `${high}%` }}
          title={`High: ${stats.bySeverity.High}`}
        />
        <div
          className="stacked-seg sev-medium"
          style={{ width: `${med}%` }}
          title={`Medium: ${stats.bySeverity.Medium}`}
        />
        <div
          className="stacked-seg sev-low"
          style={{ width: `${low}%` }}
          title={`Low: ${stats.bySeverity.Low}`}
        />
      </div>
      <div className="stacked-legend">
        <span>Critical</span>
        <span>High</span>
        <span>Medium</span>
        <span>Low</span>
      </div>
    </div>
  );
})()}

                <div className="stat-box">
                  <span className="stat-label">Total Threats</span>
                  <span className="stat-value">{stats.totalThreats}</span>
                </div>
                <div className="stat-box">
                  <span className="stat-label">Total Incidents</span>
                  <span className="stat-value">{stats.totalIncidents}</span>
                </div>
              </div>

              <h3>Threats by Severity</h3>
              <div className="severity-bars">
                {(["Critical", "High", "Medium", "Low"] as const).map((sev) => {
                  const count = stats.bySeverity[sev];
                  const max = Math.max(
                    1,
                    ...Object.values(stats.bySeverity)
                  );
                  const width = (count / max) * 100;
                  return (
                    <div key={sev} className="sev-bar-row">
                      <span className="sev-bar-label">{sev}</span>
                      <div className="sev-bar-track">
                        <div
                          className={`sev-bar-fill sev-${sev.toLowerCase()}`}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                      <span className="sev-bar-count">{count}</span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p>No stats yet.</p>
          )}
        </section>
      )}
    </div>
  );
}

export default App;
