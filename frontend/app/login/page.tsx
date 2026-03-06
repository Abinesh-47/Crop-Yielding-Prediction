"use client";

import React, { useState } from "react";
import { useRouter } from 'next/navigation';
import Link from "next/link";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleLogin() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('http://127.0.0.1:8000/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Login failed: ${res.status} ${txt}`);
      }
      const data = await res.json();
      localStorage.setItem('auth_token', data.token);
      localStorage.setItem('auth_user', data.username || '');
      router.push('/');
    } catch (err: any) {
      setError(err?.message ?? 'Login error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-black">
      <div className="w-full max-w-md bg-white dark:bg-zinc-900 p-8 rounded shadow">
        <h1 className="text-2xl font-bold mb-6 text-black dark:text-white text-center">Crop Yield Prediction</h1>
        <h2 className="text-lg font-semibold mb-4 text-black dark:text-white">Sign in</h2>
        <div className="flex flex-col gap-3">
          <input value={username} onChange={(e)=>setUsername(e.target.value)} placeholder="Username" className="px-3 py-2 rounded border bg-white dark:bg-zinc-800 text-black dark:text-white" />
          <input value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="Password" type="password" className="px-3 py-2 rounded border bg-white dark:bg-zinc-800 text-black dark:text-white" />
          <button onClick={handleLogin} disabled={loading} className="mt-2 px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 disabled:bg-green-400 font-medium">{loading ? 'Signing in…' : 'Sign in'}</button>
          {error && <div className="text-red-600 text-sm mt-2">{error}</div>}
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-4 text-center">
          Don't have an account? <Link href="/register" className="text-blue-600 hover:underline">Create one</Link>
        </p>
      </div>
    </main>
  );
}
