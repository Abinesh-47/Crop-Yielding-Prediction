"use client";

import React, { useState } from "react";
import Link from "next/link";

export default function RegisterPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleRegister() {
    setError(null);
    setSuccess(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    if (username.length < 3) {
      setError("Username must be at least 3 characters");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('http://127.0.0.1:8000/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Registration failed: ${res.status} ${txt}`);
      }
      const data = await res.json();
      setSuccess(`Account created! Redirecting to login...`);
      setUsername("");
      setPassword("");
      setConfirmPassword("");
      setTimeout(() => window.location.href = '/login', 2000);
    } catch (err: any) {
      setError(err?.message ?? 'Registration error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-black">
      <div className="w-full max-w-md bg-white dark:bg-zinc-900 p-8 rounded shadow">
        <h1 className="text-2xl font-bold mb-6 text-black dark:text-white text-center">Crop Yield Prediction</h1>
        <h2 className="text-lg font-semibold mb-4 text-black dark:text-white">Create Account</h2>
        <div className="flex flex-col gap-3">
          <input 
            value={username} 
            onChange={(e)=>setUsername(e.target.value)} 
            placeholder="Username (min 3 chars)" 
            className="px-3 py-2 rounded border bg-white dark:bg-zinc-800 text-black dark:text-white" 
          />
          <input 
            value={password} 
            onChange={(e)=>setPassword(e.target.value)} 
            placeholder="Password (min 6 chars)" 
            type="password" 
            className="px-3 py-2 rounded border bg-white dark:bg-zinc-800 text-black dark:text-white" 
          />
          <input 
            value={confirmPassword} 
            onChange={(e)=>setConfirmPassword(e.target.value)} 
            placeholder="Confirm Password" 
            type="password" 
            className="px-3 py-2 rounded border bg-white dark:bg-zinc-800 text-black dark:text-white" 
          />
          <button 
            onClick={handleRegister} 
            disabled={loading} 
            className="mt-2 px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 disabled:bg-green-400 font-medium"
          >
            {loading ? 'Creating account…' : 'Register'}
          </button>
          {error && <div className="text-red-600 text-sm mt-2">{error}</div>}
          {success && <div className="text-green-600 text-sm mt-2">{success}</div>}
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-4 text-center">
          Already have an account? <Link href="/login" className="text-blue-600 hover:underline">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
