# app.py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from typing import Optional
import joblib
import json
from pathlib import Path
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import requests
import uuid
from fastapi import Header, HTTPException
import os

MODEL_DIR = Path(__file__).parent / "models"
INFO_PATH = MODEL_DIR / "model_info.json"
USERS_FILE = Path(__file__).parent / "users.json"
HISTORY_FILE = Path(__file__).parent / "predictions_history.json"

app = FastAPI(title="Crop Yield Prediction API")


@app.get("/", include_in_schema=False)
def root_info():
    # Redirect root to the Swagger UI docs for convenience
    return RedirectResponse(url="/docs")

# Allow frontend to access backend (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # allow all during development
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load users from file or use defaults
def load_users():
    if USERS_FILE.exists():
        return json.loads(USERS_FILE.read_text())
    return {
        "admin": "admin123",
        "farmer": "farmer123",
    }

def save_users(users):
    USERS_FILE.write_text(json.dumps(users, indent=2))

# History management functions
def load_history():
    if HISTORY_FILE.exists():
        return json.loads(HISTORY_FILE.read_text())
    return {}  # dict of {username: [predictions]}

def save_history(history):
    HISTORY_FILE.write_text(json.dumps(history, indent=2))

USERS = load_users()
TOKENS = {}  # token -> username
HISTORY = load_history()


# Request body models
class WeatherData(BaseModel):
    temperature: float
    rainfall: float
    humidity: float

class SoilData(BaseModel):
    ph: float
    organic_carbon: float
    clay: float
    sand: float
    silt: float

class PredictRequest(BaseModel):
    weather: WeatherData
    soil: SoilData
    soil_type: str
    fertilizer: str
    crop_type: str

class PredictResponse(BaseModel):
    linear_regression: float | None
    decision_tree: float | None
    random_forest: float | None
    best_model: str | None
    metrics: dict

# Load saved models
if not INFO_PATH.exists():
    raise RuntimeError("model_info.json not found. Run training first!")

model_info = json.loads(INFO_PATH.read_text())

models = {}
for name in model_info["results"].keys():
    model_file = MODEL_DIR / f"{name}.joblib"
    if not model_file.exists():
        raise RuntimeError(f"Missing model file: {model_file}")
    models[name] = joblib.load(model_file)

@app.post("/predict", response_model=PredictResponse)
def predict(req: PredictRequest, authorization: Optional[str] = Header(None)):
    # Require Authorization: Bearer <token>
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1]
    if token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    # Convert request data to DataFrame input
    row = {
        "temperature": req.weather.temperature,
        "rainfall": req.weather.rainfall,
        "humidity": req.weather.humidity,
        "soil_ph": req.soil.ph,
        "soil_organic_carbon": req.soil.organic_carbon,
        "clay_percentage": req.soil.clay,
        "sand_percentage": req.soil.sand,
        "silt_percentage": req.soil.silt,
        "soil_type": req.soil_type,
        "fertilizer": req.fertilizer,
        "crop_type": req.crop_type,
    }

    X = pd.DataFrame([row])

    preds = {}
    for name, model in models.items():
        try:
            preds[name] = float(round(model.predict(X)[0], 2))
        except:
            preds[name] = None

    return PredictResponse(
        linear_regression=preds.get("linear_regression"),
        decision_tree=preds.get("decision_tree"),
        random_forest=preds.get("random_forest"),
        best_model=model_info.get("best_model"),
        metrics=model_info.get("results"),
    )

class WeatherResponse(BaseModel):
    temperature: float
    humidity: float
    rainfall: float
    location: str
    description: str

@app.get("/weather", response_model=WeatherResponse)
def get_weather(location: str, api_key: Optional[str] = None, authorization: Optional[str] = Header(None)):

    """
    Fetch weather data from OpenWeatherMap API.
    Uses geocoding first to resolve ambiguous or small place names, then fetches by lat/lon.
    If `api_key` is not provided in the request, this will try to read
    the key from the environment variable `OPENWEATHER_API_KEY`.
    Returns a friendly 404 if the location cannot be resolved, and returns clear errors
    instead of raising an internal 500 for known failure modes.
    """

    # allow backend to use server-side API key when frontend doesn't send one
    if not api_key:
        api_key = os.environ.get("OPENWEATHER_API_KEY")
        if not api_key:
            # Try reading a key file `.openweather_key` placed in the ml_server directory
            key_file = Path(__file__).parent / ".openweather_key"
            if key_file.exists():
                api_key = key_file.read_text().strip()
        if not api_key:
            raise HTTPException(status_code=401, detail="OpenWeatherMap API key not configured. Set OPENWEATHER_API_KEY on the server, create a .openweather_key file, or provide api_key param.")
    try:
        # First try the geocoding endpoint to resolve the place name to coordinates
        geo_url = f"https://api.openweathermap.org/geo/1.0/direct?q={location}&limit=1&appid={api_key}"
        geo_resp = requests.get(geo_url, timeout=5)
        # If geocoding returns 404 or 401, bubble up a friendly error
        if geo_resp.status_code == 401:
            raise HTTPException(status_code=401, detail="OpenWeatherMap API key unauthorized")
        if geo_resp.status_code >= 400:
            # For other client errors return a helpful message
            raise HTTPException(status_code=502, detail=f"Geocoding error from OpenWeatherMap: {geo_resp.status_code}")

        geo_data = geo_resp.json()
        if not isinstance(geo_data, list) or len(geo_data) == 0:
            # Location not found via geocoding
            raise HTTPException(status_code=404, detail="Location not found by geocoding; please enter weather manually or try a nearby city")

        lat = geo_data[0].get("lat")
        lon = geo_data[0].get("lon")

        # Now fetch weather by coordinates (more reliable)
        url = f"https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={api_key}&units=metric"
        response = requests.get(url, timeout=5)
        if response.status_code == 401:
            raise HTTPException(status_code=401, detail="OpenWeatherMap API key unauthorized")
        if response.status_code == 404:
            raise HTTPException(status_code=404, detail="Weather not found for resolved coordinates")
        response.raise_for_status()
        data = response.json()

        # Extract weather data
        temp = data.get("main", {}).get("temp", 25.0)
        humidity = data.get("main", {}).get("humidity", 75.0)
        description = data.get("weather", [{}])[0].get("description", "clear sky")

        # Estimate rainfall (mm) - OpenWeatherMap provides rain in last 1h/3h
        rain = data.get("rain", {}).get("1h", 0.0)
        if rain == 0:
            clouds = data.get("clouds", {}).get("all", 0)
            rain = (clouds / 100) * 10  # rough estimation

        location_name = data.get("name") or location

        return WeatherResponse(
            temperature=float(temp),
            humidity=float(humidity),
            rainfall=float(rain),
            location=location_name,
            description=description,
        )
    except HTTPException:
        # Re-raise HTTPExceptions we intentionally created above
        raise
    except requests.exceptions.RequestException as e:
        # network/timeout/etc
        raise HTTPException(status_code=502, detail=f"Failed to fetch weather data: {str(e)}")
    except Exception as e:
        # catch-all for unexpected errors
        raise HTTPException(status_code=500, detail=f"Error processing weather data: {str(e)}")


class RegisterRequest(BaseModel):
    username: str
    password: str


@app.post("/register")
def register(req: RegisterRequest):
    """Register a new user with username and password (min 6 chars)."""
    username = req.username.strip()
    password = req.password
    
    # Validation
    if not username or len(username) < 3:
        raise HTTPException(status_code=400, detail="Username must be at least 3 characters")
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if username in USERS:
        raise HTTPException(status_code=400, detail="Username already exists")
    
    # Add user and save
    USERS[username] = password
    save_users(USERS)
    
    return {"status": "ok", "message": f"User '{username}' registered successfully"}



class LoginRequest(BaseModel):
    username: str
    password: str


@app.post("/login")
def login(req: LoginRequest):
    username = req.username
    password = req.password
    if username not in USERS or USERS[username] != password:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    token = str(uuid.uuid4())
    TOKENS[token] = username
    return {"token": token, "username": username}


@app.post("/logout")
def logout(authorization: Optional[str] = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1]
    TOKENS.pop(token, None)
    return {"status": "ok"}


# History endpoints
class HistoryRequest(BaseModel):
    """Save a prediction to user history."""
    location: str = ""  # optional, defaults to empty string if not provided
    weather: WeatherData
    soil: SoilData
    soil_type: str
    fertilizer: str
    crop_type: str
    predictions: dict  # {model_name: prediction_value}
    best_model: str
    metrics: dict = {}


@app.post("/history")
def save_prediction(req: HistoryRequest, authorization: Optional[str] = Header(None)):
    """Save a prediction to the user's history."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1]
    if token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    
    username = TOKENS[token]
    
    # Create history entry
    from datetime import datetime
    entry = {
        "id": str(uuid.uuid4()),
        "timestamp": datetime.utcnow().isoformat(),
        "location": req.location,
        "weather": req.weather.dict(),
        "soil": req.soil.dict(),
        "soil_type": req.soil_type,
        "fertilizer": req.fertilizer,
        "crop_type": req.crop_type,
        "predictions": req.predictions,
        "best_model": req.best_model,
        "metrics": req.metrics if hasattr(req, 'metrics') else {},
    }
    
    # Add to user's history
    if username not in HISTORY:
        HISTORY[username] = []
    HISTORY[username].append(entry)
    
    # Save to file
    save_history(HISTORY)
    
    return {"status": "ok", "id": entry["id"]}


@app.get("/history")
def get_history(authorization: Optional[str] = Header(None)):
    """Fetch all predictions for the logged-in user."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1]
    if token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    
    username = TOKENS[token]
    return {"predictions": HISTORY.get(username, [])}


@app.delete("/history/{prediction_id}")
def delete_prediction(prediction_id: str, authorization: Optional[str] = Header(None)):
    """Delete a specific prediction from user's history."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1]
    if token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    
    username = TOKENS[token]
    
    if username in HISTORY:
        HISTORY[username] = [p for p in HISTORY[username] if p["id"] != prediction_id]
        save_history(HISTORY)
        return {"status": "ok"}
    
    raise HTTPException(status_code=404, detail="Prediction not found")

# Run with:
# uvicorn app:app --reload --port 8000

