export type WeatherData = {
  temperature: number;
  rainfall: number;
  humidity: number;
};

export type SoilData = {
  ph: number;
  organic_carbon: number;
  clay: number;
  sand: number;
  silt: number;
};

export type PredictionResult = {
  linear_regression: number | null;
  decision_tree: number | null;
  random_forest: number | null;
  best_model?: string;
  metrics?: Record<string, any>;
};

const BASE = process.env.NEXT_PUBLIC_ML_API_URL ?? "http://localhost:8000";

export async function predictYieldApi(
  weather: WeatherData,
  soil: SoilData,
  soil_type: string,
  fertilizer: string,
  crop_type: string
): Promise<PredictionResult> {
  const payload = {
    weather,
    soil,
    soil_type,
    fertilizer,
    crop_type,
  };

  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
  const headers: Record<string,string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${BASE}/predict`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Prediction API error ${res.status}: ${text}`);
  }

  return res.json();
}
