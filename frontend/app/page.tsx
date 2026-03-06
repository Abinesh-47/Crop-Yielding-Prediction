"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from 'next/navigation';
import { predictYieldApi } from "../src/services/mlApi"; // <- relative path from app/page.tsx to src/services/mlApi.ts

// chart imports
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

type FormState = {
  temperature: number;
  rainfall: number;
  humidity: number;
  ph: number;
  organic_carbon: number;
  clay: number;
  sand: number;
  silt: number;
  soil_type: string;
  fertilizer: string;
  crop_type: string;
};

const defaultState: FormState = {
  temperature: 26.3,
  rainfall: 120,
  humidity: 75,
  ph: 6.8,
  organic_carbon: 1.5,
  clay: 25,
  sand: 40,
  silt: 35,
  soil_type: "loamy",
  fertilizer: "NPK",
  crop_type: "rice",
};

export default function Page() {
  const [form, setForm] = useState<FormState>(defaultState);
  const [location, setLocation] = useState<string>("");
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(() => (typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null));
  const [loggedInUser, setLoggedInUser] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const router = useRouter();

  useEffect(()=>{
    if (typeof window !== 'undefined'){
      const t = localStorage.getItem('auth_token');
      if (!t) {
        router.push('/login');
      } else {
        setToken(t);
        setLoggedInUser(localStorage.getItem('auth_user'));
      }
    }
    // mark mounted after running client-only code so render stays consistent
    setIsMounted(true);
  },[]);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSoilParams, setShowSoilParams] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Weather fetch is optional — users can manually enter values or skip this step.

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((s) => ({ ...s, [key]: value }));
  }

  async function fetchWeather() {
    // Call backend proxy for weather; backend will use its configured API key if available.
    if (!location.trim()) {
      setWeatherError("Please enter a location");
      return;
    }
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const weatherUrl = `http://127.0.0.1:8000/weather?location=${encodeURIComponent(location)}`;
      console.log('Fetching weather from:', weatherUrl);
        const response = await fetch(weatherUrl, { method: 'GET' });
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Weather API error:', response.status, errorText);
        throw new Error(`Weather API error: ${response.status}. Please enter weather data manually.`);
      }
      
      const data = await response.json();
      console.log('Weather data received:', data);
      setForm(s => ({
        ...s,
        temperature: data.temperature,
        humidity: data.humidity,
        rainfall: data.rainfall,
      }));
      setWeatherError(null);
    } catch (err: any) {
      console.error('Fetch weather error:', err);
      setWeatherError(err?.message ?? "Could not fetch weather data. Please enter manually.");
    } finally {
      setWeatherLoading(false);
    }
  }


  function handleLogout() {
    const t = token;
    if (t) {
      fetch('http://127.0.0.1:8000/logout', { method: 'POST', headers: { Authorization: `Bearer ${t}` } }).catch(()=>{});
    }
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
    setToken(null);
    setLoggedInUser(null);
    router.push('/login');
  }

  async function onSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await predictYieldApi(
        { temperature: form.temperature, rainfall: form.rainfall, humidity: form.humidity },
        {
          ph: form.ph,
          organic_carbon: form.organic_carbon,
          clay: form.clay,
          sand: form.sand,
          silt: form.silt,
        },
        form.soil_type,
        form.fertilizer,
        form.crop_type
      );
      setResult(res);
    } catch (err: any) {
      const msg = err?.message ?? "Unknown error";
      setError(msg);
      // If authentication failed, prompt re-login
      if (msg.includes('401')) {
        alert('Session expired or invalid. Please login again.');
        if (typeof window !== 'undefined') {
          localStorage.removeItem('auth_token');
          localStorage.removeItem('auth_user');
        }
        router.push('/login');
      }
    } finally {
      setLoading(false);
    }
  }

  async function saveToHistory() {
    if (!token) {
      alert('You must be logged in to save history. Please login.');
      router.push('/login');
      return;
    }
    if (!result) {
      alert('No prediction result to save. Please make a prediction first.');
      return;
    }
    try {
      const locationValue = location || "Not specified";
      const payload = {
        location: locationValue,
        weather: { temperature: form.temperature, rainfall: form.rainfall, humidity: form.humidity },
        soil: { ph: form.ph, organic_carbon: form.organic_carbon, clay: form.clay, sand: form.sand, silt: form.silt },
        soil_type: form.soil_type,
        fertilizer: form.fertilizer,
        crop_type: form.crop_type,
        predictions: { linear_regression: result.linear_regression, decision_tree: result.decision_tree, random_forest: result.random_forest },
        best_model: result.best_model,
        metrics: result.metrics || {},
      };
      console.log('Saving to history:', payload);
      const response = await fetch('http://127.0.0.1:8000/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      if (response.ok) {
        alert('Prediction saved to history!');
        await fetchHistory();
      } else if (response.status === 401) {
        // token invalid/expired
        if (typeof window !== 'undefined') {
          localStorage.removeItem('auth_token');
          localStorage.removeItem('auth_user');
        }
        alert('Session expired. Please login again to save history.');
        router.push('/login');
      } else {
        const errorData = await response.json();
        console.error('Error response:', errorData);
        alert(`Failed to save prediction: ${errorData.detail || 'Unknown error'}`);
      }
    } catch (err: any) {
      alert(`Error saving to history: ${err?.message}`);
    }
  }

  async function fetchHistory() {
    if (!token) return;
    setHistoryLoading(true);
    try {
      const response = await fetch('http://127.0.0.1:8000/history', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setHistory(data.predictions || []);
      }
    } catch (err: any) {
      console.error('Failed to fetch history:', err);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function deleteFromHistory(predictionId: string) {
    if (!token) return;
    if (!confirm('Delete this prediction from history?')) return;
    try {
      const response = await fetch(`http://127.0.0.1:8000/history/${predictionId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        await fetchHistory();
      }
    } catch (err: any) {
      alert(`Error deleting prediction: ${err?.message}`);
    }
  }

  function loadFromHistory(entry: any) {
    setLocation(entry.location);
    setForm({
      temperature: entry.weather.temperature,
      rainfall: entry.weather.rainfall,
      humidity: entry.weather.humidity,
      ph: entry.soil.ph,
      organic_carbon: entry.soil.organic_carbon,
      clay: entry.soil.clay,
      sand: entry.soil.sand,
      silt: entry.soil.silt,
      soil_type: entry.soil_type,
      fertilizer: entry.fertilizer,
      crop_type: entry.crop_type,
    });
    setResult({
      linear_regression: entry.predictions.linear_regression,
      decision_tree: entry.predictions.decision_tree,
      random_forest: entry.predictions.random_forest,
      best_model: entry.best_model,
      metrics: entry.metrics || {},
    });
    setShowHistory(false);
  }

  const soilTypes = ["loamy", "sandy", "clayey", "silty", "peaty", "chalky", "unknown"];
  const fertilizers = ["NPK", "Urea", "DAP", "Compost", "None"];
  const crops = ["rice", "wheat", "maize", "sugarcane", "cotton", "vegetable", "other"];

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-black p-8">
      <div className="mx-auto max-w-4xl bg-white dark:bg-zinc-900 rounded-lg shadow p-8">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold text-black dark:text-white">Crop Yield Prediction</h1>
          <div className="flex items-center gap-3">
              <div className="text-sm text-green-600">{isMounted && loggedInUser ? `Welcome, ${loggedInUser}` : ''}</div>
            <button onClick={handleLogout} className="px-3 py-2 bg-red-600 text-white rounded hover:bg-red-700">Logout</button>
          </div>
        </div>

        {/* Location & Weather Section */}
        <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-900 rounded">
          <h2 className="font-semibold mb-2 text-black dark:text-white">Get Weather Data from Location <span className="text-xs text-gray-600 dark:text-gray-400">(Optional)</span></h2>
          <p className="text-xs text-gray-600 dark:text-gray-400 mb-2">Enter a city name to auto-fill weather data, or manually enter values below.</p>
          <div className="flex gap-2 mb-2">
            <input
              type="text"
              placeholder="Enter city name (e.g., Delhi, Mumbai)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && fetchWeather()}
              className="flex-1 rounded-md border px-3 py-2 text-black dark:text-white dark:bg-zinc-800"
            />
            <button
              onClick={fetchWeather}
              disabled={weatherLoading}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-blue-400"
            >
              {weatherLoading ? "Loading..." : "Get Weather"}
            </button>
          </div>
          {/* Removed API-key input per UX decision: only location is requested. */}
          {weatherError && <p className="text-orange-600 dark:text-orange-400 text-sm">{weatherError}</p>}
          {location && !weatherError && <p className="text-green-600 dark:text-green-400 text-sm">✓ Weather data loaded for {location}</p>}
        </div>

        <form onSubmit={onSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium">Temperature (°C)</label>
            <input type="number" step="0.1" value={form.temperature}
              onChange={(e)=>update("temperature", Number(e.target.value))}
              className="mt-1 block w-full rounded-md border px-3 py-2" />
          </div>

          <div>
            <label className="block text-sm font-medium">Rainfall (mm)</label>
            <input type="number" step="0.1" value={form.rainfall}
              onChange={(e)=>update("rainfall", Number(e.target.value))}
              className="mt-1 block w-full rounded-md border px-3 py-2" />
          </div>

          <div>
            <label className="block text-sm font-medium">Humidity (%)</label>
            <input type="number" step="0.1" value={form.humidity}
              onChange={(e)=>update("humidity", Number(e.target.value))}
              className="mt-1 block w-full rounded-md border px-3 py-2" />
          </div>

          <div>
            <label className="block text-sm font-medium">Soil pH</label>
            <input type="number" step="0.1" value={form.ph}
              onChange={(e)=>update("ph", Number(e.target.value))}
              className="mt-1 block w-full rounded-md border px-3 py-2" />
          </div>

          <div className="md:col-span-2 flex items-center">
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" className="rounded border-gray-300 text-blue-600" checked={showSoilParams} onChange={(e)=>setShowSoilParams(e.target.checked)} />
              <span className="text-sm text-gray-700 dark:text-gray-300">Show soil composition parameters (organic carbon, clay, sand, silt)</span>
            </label>
          </div>

          {showSoilParams && (
            <>
              <div>
                <label className="block text-sm font-medium">Organic Carbon (%)</label>
                <input type="number" step="0.01" value={form.organic_carbon}
                  onChange={(e)=>update("organic_carbon", Number(e.target.value))}
                  className="mt-1 block w-full rounded-md border px-3 py-2" />
              </div>

              <div>
                <label className="block text-sm font-medium">Clay (%)</label>
                <input type="number" step="0.1" value={form.clay}
                  onChange={(e)=>update("clay", Number(e.target.value))}
                  className="mt-1 block w-full rounded-md border px-3 py-2" />
              </div>

              <div>
                <label className="block text-sm font-medium">Sand (%)</label>
                <input type="number" step="0.1" value={form.sand}
                  onChange={(e)=>update("sand", Number(e.target.value))}
                  className="mt-1 block w-full rounded-md border px-3 py-2" />
              </div>

              <div>
                <label className="block text-sm font-medium">Silt (%)</label>
                <input type="number" step="0.1" value={form.silt}
                  onChange={(e)=>update("silt", Number(e.target.value))}
                  className="mt-1 block w-full rounded-md border px-3 py-2" />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium">Soil Type</label>
            <select value={form.soil_type} onChange={(e)=>update("soil_type", e.target.value)}
              className="mt-1 block w-full rounded-md border px-3 py-2 bg-white dark:bg-zinc-800 text-black dark:text-white">
              {soilTypes.map(s => <option key={s} value={s} className="bg-white text-black">{s}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium">Fertilizer</label>
            <select value={form.fertilizer} onChange={(e)=>update("fertilizer", e.target.value)}
              className="mt-1 block w-full rounded-md border px-3 py-2 bg-white dark:bg-zinc-800 text-black dark:text-white">
              {fertilizers.map(f => <option key={f} value={f} className="bg-white text-black">{f}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium">Crop Type</label>
            <select value={form.crop_type} onChange={(e)=>update("crop_type", e.target.value)}
              className="mt-1 block w-full rounded-md border px-3 py-2 bg-white dark:bg-zinc-800 text-black dark:text-white">
              {crops.map(c => <option key={c} value={c} className="bg-white text-black">{c}</option>)}
            </select>
          </div>

        </form>

        <div className="mt-6 flex gap-2 flex-wrap">
          <button onClick={onSubmit}
            className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700"
            disabled={loading}>
            {loading ? "Predicting…" : "Predict"}
          </button>

          <button onClick={() => { setForm(defaultState); setResult(null); setError(null); }}
            className="px-4 py-2 bg-gray-400 text-white rounded hover:bg-gray-500 dark:bg-gray-600 dark:hover:bg-gray-700">
            Reset
          </button>

          {result && (
            <button onClick={saveToHistory}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">
              Save to History
            </button>
          )}

          <button onClick={() => { setShowHistory(!showHistory); if (!showHistory) fetchHistory(); }}
            className="px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-700">
            {showHistory ? "Hide" : "Show"} History
          </button>
        </div>

        {showHistory && (
          <section className="mt-6 bg-blue-50 dark:bg-blue-900 p-4 rounded">
            <h2 className="text-lg font-semibold mb-4 text-black dark:text-white">Prediction History</h2>
            {historyLoading && <p className="text-gray-600 dark:text-gray-300">Loading history...</p>}
            {!historyLoading && history.length === 0 && <p className="text-gray-600 dark:text-gray-300">No predictions saved yet.</p>}
            {history.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-blue-200 dark:bg-blue-800">
                    <tr>
                      <th className="px-2 py-2">Date</th>
                      <th className="px-2 py-2">Location</th>
                      <th className="px-2 py-2">Crop</th>
                      <th className="px-2 py-2">Soil Type</th>
                      <th className="px-2 py-2">Best Model</th>
                      <th className="px-2 py-2">Final Prediction (kg/ha)</th>
                      <th className="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((entry: any) => {
                      const bestModelKey = entry.best_model?.toLowerCase().replace(" ", "_") || "";
                      const finalPrediction = entry.predictions[bestModelKey] || 'N/A';
                      return (
                        <tr key={entry.id} className="border-b dark:border-gray-700 hover:bg-blue-100 dark:hover:bg-blue-800">
                          <td className="px-2 py-2 text-xs">{new Date(entry.timestamp).toLocaleDateString()}</td>
                          <td className="px-2 py-2 capitalize">{entry.location}</td>
                          <td className="px-2 py-2 capitalize">{entry.crop_type}</td>
                          <td className="px-2 py-2 capitalize">{entry.soil_type}</td>
                          <td className="px-2 py-2">{entry.best_model}</td>
                          <td className="px-2 py-2 font-semibold">{finalPrediction}</td>
                          <td className="px-2 py-2">
                            <button onClick={() => loadFromHistory(entry)} className="text-blue-600 hover:underline mr-2">Load</button>
                            <button onClick={() => deleteFromHistory(entry.id)} className="text-red-600 hover:underline">Delete</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {error && (
          <div className="mt-4 text-red-600">
            Error: {error}
          </div>
        )}

        {result && (
          <section className="mt-6 bg-gray-50 dark:bg-zinc-800 p-4 rounded">
            <h2 className="text-lg font-semibold mb-2">Prediction Result</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-3 bg-white dark:bg-zinc-900 rounded shadow">
                <div className="text-sm text-gray-500">Linear Regression</div>
                <div className="text-2xl font-bold">{result.linear_regression?.toFixed(2) || 'N/A'} <span className="text-sm text-gray-600 dark:text-gray-400">kg/ha</span></div>
              </div>

              <div className="p-3 bg-white dark:bg-zinc-900 rounded shadow">
                <div className="text-sm text-gray-500">Decision Tree</div>
                <div className="text-2xl font-bold">{result.decision_tree?.toFixed(2) || 'N/A'} <span className="text-sm text-gray-600 dark:text-gray-400">kg/ha</span></div>
              </div>

              <div className="p-3 bg-white dark:bg-zinc-900 rounded shadow">
                <div className="text-sm text-gray-500">Random Forest</div>
                <div className="text-2xl font-bold">{result.random_forest?.toFixed(2) || 'N/A'} <span className="text-sm text-gray-600 dark:text-gray-400">kg/ha</span></div>
              </div>
            </div>

            {/* Chart: Predictions comparison */}
            <div className="mt-6">
              <h3 className="font-medium mb-2">Yield Predictions by Model</h3>
              <div className="bg-white dark:bg-zinc-900 p-4 rounded shadow">
                {(() => {
                  const predictions = [
                    { name: 'Linear Regression', value: result.linear_regression ?? 0 },
                    { name: 'Decision Tree', value: result.decision_tree ?? 0 },
                    { name: 'Random Forest', value: result.random_forest ?? 0 },
                  ];
                  const data = {
                    labels: predictions.map(p => p.name),
                    datasets: [
                      {
                        label: 'Yield (kg/ha)',
                        data: predictions.map(p => p.value),
                        backgroundColor: [
                          'rgba(59,130,246,0.8)',   // blue
                          'rgba(168,85,247,0.8)',   // purple
                          'rgba(16,185,129,0.8)',   // green
                        ],
                        borderColor: [
                          'rgba(59,130,246,1)',
                          'rgba(168,85,247,1)',
                          'rgba(16,185,129,1)',
                        ],
                        borderWidth: 1,
                      },
                    ],
                  };
                  const options = {
                    responsive: true,
                    plugins: {
                      legend: { position: 'top' as const },
                      title: { display: false },
                    },
                    scales: {
                      y: { beginAtZero: true }
                    }
                  };
                  return <Bar data={data} options={options} />;
                })()}
              </div>
            </div>

            <div className="mt-4">
              <strong>Best model:</strong> <span className="font-semibold">{result.best_model}</span>
            </div>

            <div className="mt-4">
              <h3 className="font-medium">Validation metrics</h3>
              <table className="w-full text-left mt-2">
                <thead>
                  <tr className="text-sm text-gray-500">
                    <th>Model</th><th>RMSE (kg/ha)</th><th>MAE (kg/ha)</th><th>R²</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.metrics || {}).map(([k, v]: any) => (
                    <tr key={k} className="border-t">
                      <td className="py-2 capitalize">{k.replace("_"," ")}</td>
                      <td>{v.rmse?.toFixed(2)}</td>
                      <td>{v.mae?.toFixed(2)}</td>
                      <td>{v.r2?.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Chart: RMSE & MAE comparison */}
            <div className="mt-6">
              <h3 className="font-medium mb-2">Model Comparison (lower RMSE/MAE is better)</h3>
              <div className="bg-white dark:bg-zinc-900 p-4 rounded shadow">
                {(() => {
                  // prepare chart data from result.metrics
                  const metrics = result.metrics || {};
                  const order = ['linear_regression', 'decision_tree', 'random_forest'];
                  const labels = order.map(k => k.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase()));
                  const rmseData = order.map(k => metrics[k]?.rmse ?? 0);
                  const maeData = order.map(k => metrics[k]?.mae ?? 0);

                  const data = {
                    labels,
                    datasets: [
                      {
                        label: 'RMSE (kg/ha)',
                        data: rmseData,
                        backgroundColor: 'rgba(59,130,246,0.8)',
                      },
                      {
                        label: 'MAE (kg/ha)',
                        data: maeData,
                        backgroundColor: 'rgba(16,185,129,0.8)',
                      },
                    ],
                  };

                  const options = {
                    responsive: true,
                    plugins: {
                      legend: { position: 'top' as const },
                      title: { display: false },
                    },
                    scales: {
                      y: { beginAtZero: true }
                    }
                  };

                  return <Bar data={data} options={options} />;
                })()}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
