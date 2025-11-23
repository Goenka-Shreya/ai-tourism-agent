// ---- DOM ELEMENTS ----
const cityInput = document.getElementById("city-input");
const btnGo = document.getElementById("btn-go");


const aiResponseDiv = document.getElementById("ai-response");
const weatherOutputDiv = document.getElementById("weather-output");
const placesOutputUl = document.getElementById("places-output");

const loadingOverlay = document.getElementById("loading-overlay");

// ---- MAIN ORCHESTRATOR (PARENT AGENT) ----
async function tourismAgent(mode) {
  const city = cityInput.value.trim();

  if (!city) {
    updateAI(
      "Please enter a city name first so I can ask my agents to work. 😊"
    );
    return;
  }

  try {
    showLoading(true);
    updateAI("Let me talk to my agents and plan your trip…");

    // 1) Geocode city using Nominatim (to get lat/lon)
    const geo = await geocodingAgent(city);

    if (!geo) {
      updateAI(
        `I’m not sure “${city}” exists as a place I can find. ` +
          `I don’t know this place exists. 🙁`
      );
      weatherOutputDiv.textContent = "—";
      renderPlaces([]);
      return;
    }

    const { lat, lon, displayName } = geo;
    // If user asked only for places, clear any old weather
    if (mode === "places") {
      weatherOutputDiv.textContent = "—";
    }


    let weatherData = null;
    let placesData = [];

    // 2) Call Weather Agent
    if (mode === "weather" || mode === "both") {
      weatherData = await weatherAgent(lat, lon, displayName);
    }

    // 3) Call Places Agent
    if (mode === "places" || mode === "both") {
      placesData = await placesAgent(lat, lon);
    }

    // 4) Parent agent builds final AI-style response
    const finalMessage = buildAIMessage(displayName, weatherData, placesData, mode);
    updateAI(finalMessage);
  } catch (err) {
    console.error(err);
    updateAI(
      "Oops, something went wrong while talking to the agents. Please try again in a bit."
    );
  } finally {
    showLoading(false);
  }
}

// ---- CHILD AGENT: GEOCODING (Nominatim) ----
async function geocodingAgent(city) {
  const url =
    "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" +
    encodeURIComponent(city);

  const res = await fetch(url, {
    headers: {
      // Helps Nominatim identify traffic source (good practice)
      "Accept-Language": "en",
    },
  });

  const data = await res.json();

  if (!Array.isArray(data) || data.length === 0) {
    return null;
  }

  const place = data[0];
  return {
    lat: parseFloat(place.lat),
    lon: parseFloat(place.lon),
    displayName: place.display_name,
  };
}

// ---- CHILD AGENT: WEATHER (Open-Meteo) ----
async function weatherAgent(lat, lon, displayName) {
  const url =
    "https://api.open-meteo.com/v1/forecast?" +
    "latitude=" +
    lat +
    "&longitude=" +
    lon +
    "&current_weather=true&hourly=precipitation_probability";

  const res = await fetch(url);
  const data = await res.json();

  const current = data.current_weather;
  const hourly = data.hourly;

  let rainChance = null;

  // Simple way to get some rain probability if available
  if (
    hourly &&
    Array.isArray(hourly.precipitation_probability) &&
    hourly.precipitation_probability.length > 0
  ) {
    rainChance = hourly.precipitation_probability[0];
  }

  const weatherResult = {
    cityName: displayName,
    temperature: current ? current.temperature : null,
    windspeed: current ? current.windspeed : null,
    rainChance: rainChance,
  };

  renderWeather(weatherResult);
  return weatherResult;
}

// ---- CHILD AGENT: PLACES (Overpass API) ----
async function placesAgent(lat, lon) {
  // Overpass query: look for tourist attractions around the coordinates.
  const overpassQuery = `
    [out:json][timeout:25];
    (
      node["tourism"~"attraction|museum|zoo|viewpoint|theme_park|gallery"]["name"](around:50000,${lat},${lon});
      way["tourism"~"attraction|museum|zoo|viewpoint|theme_park|gallery"]["name"](around:50000,${lat},${lon});
      relation["tourism"~"attraction|museum|zoo|viewpoint|theme_park|gallery"]["name"](around:50000,${lat},${lon});
    );
    out center 20;
  `;

  const url =
    "https://overpass-api.de/api/interpreter?data=" +
    encodeURIComponent(overpassQuery);

  const res = await fetch(url);
  const data = await res.json();

  // Map by name so we don't repeat the same place
  const byName = new Map();

  if (Array.isArray(data.elements)) {
    data.elements.forEach((el) => {
      if (!el.tags) return;

      // Prefer English name if available, otherwise fall back to local name
      const nameEn = el.tags["name:en"];
      const nameLocal = el.tags.name;
      const displayName = nameEn || nameLocal;

      if (!displayName) return;

      const kind = inferPlaceKind(el.tags); // e.g. "museum", "zoo", "viewpoint"

      if (!byName.has(displayName)) {
        byName.set(displayName, { name: displayName, kind });
      }
    });
  }


  // Take up to 5 unique places
  const placesArray = Array.from(byName.values()).slice(0, 5);

  // Try to translate non-English names to English
  const translatedPlaces = [];
  for (const place of placesArray) {
    let newName = place.name;
    try {
      if (!isProbablyEnglish(place.name)) {
        newName = await translateToEnglish(place.name);
      }
    } catch (e) {
      console.error("Translation failed", e);
    }
    translatedPlaces.push({ ...place, name: newName });
  }

  renderPlaces(translatedPlaces);
  return translatedPlaces;
}


// Simple helper: convert raw OSM tags → nice English label
function inferPlaceKind(tags) {
  if (tags.tourism) {
    switch (tags.tourism) {
      case "museum":
        return "museum";
      case "zoo":
        return "zoo";
      case "gallery":
        return "art gallery";
      case "theme_park":
        return "theme park";
      case "viewpoint":
        return "viewpoint";
      case "attraction":
        return "tourist attraction";
    }
  }

  if (tags.leisure === "park" || tags.amenity === "park") {
    return "park";
  }
  if (tags.historic) {
    return "historic site";
  }
  if (tags.natural) {
    return "natural attraction";
  }

  return "tourist spot";
}


// Simple helper: convert raw OSM tags → nice English label
function inferPlaceKind(tags) {
  if (tags.tourism) {
    switch (tags.tourism) {
      case "museum":
        return "museum";
      case "zoo":
        return "zoo";
      case "gallery":
        return "art gallery";
      case "theme_park":
        return "theme park";
      case "viewpoint":
        return "viewpoint";
      case "attraction":
        return "tourist attraction";
    }
  }

  if (tags.leisure === "park" || tags.amenity === "park") {
    return "park";
  }
  if (tags.historic) {
    return "historic site";
  }
  if (tags.natural) {
    return "natural attraction";
  }

  return "tourist spot";
}


// ---- UI HELPERS ----
function updateAI(message) {
  aiResponseDiv.textContent = message;
}

function renderWeather(info) {
  if (!info || info.temperature == null) {
    weatherOutputDiv.textContent = "Weather data not available right now.";
    return;
  }

  let text = `In ${info.cityName}, it’s currently ${info.temperature}°C.`;
  if (info.rainChance != null) {
    text += ` There is a ${info.rainChance}% chance of rain.`;
  }
  if (info.windspeed != null) {
    text += ` Wind speed is about ${info.windspeed} km/h.`;
  }

  weatherOutputDiv.textContent = text;
}
// Detect if a string is already mostly English (Latin characters)
function isProbablyEnglish(text) {
  return /^[\u0000-\u024F\s'.,-]+$/.test(text);
}

// Translate any text to English using LibreTranslate
async function translateToEnglish(text) {
  const res = await fetch("https://libretranslate.com/translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      q: text,
      source: "auto",
      target: "en",
      format: "text",
    }),
  });

  const data = await res.json();
  // If something goes wrong, just return original text
  return data.translatedText || text;
}

function renderPlaces(places) {
  placesOutputUl.innerHTML = "";

  if (!places || places.length === 0) {
    const li = document.createElement("li");
    li.textContent = "I couldn’t find popular tourist attractions nearby.";
    placesOutputUl.appendChild(li);
    return;
  }

  places.forEach((place) => {
    const li = document.createElement("li");
    const typeText = place.kind ? ` – ${place.kind}` : "";
    li.textContent = place.name + typeText;
    placesOutputUl.appendChild(li);
  });
}


function buildAIMessage(cityName, weatherData, placesData, mode) {
  const shortCity =
    typeof cityName === "string" ? cityName.split(",")[0] : "this place";

  let parts = [];

  if (mode === "weather" || mode === "both") {
    if (weatherData && weatherData.temperature != null) {
      const rainText =
        weatherData.rainChance != null
          ? ` with a chance of ${weatherData.rainChance}% to rain`
          : "";
      parts.push(
        `In ${shortCity} it’s currently ${weatherData.temperature}°C${rainText}.`
      );
    }
  }

  if (mode === "places" || mode === "both") {
    if (placesData && placesData.length > 0) {
      const list = placesData
        .map((p) => {
          const typeText = p.kind ? ` (${p.kind})` : "";
          return `- ${p.name}${typeText}`;
        })
        .join("\n");
      parts.push(`And these are some places you can visit:\n${list}`);
    } else if (mode !== "weather") {
      parts.push("I couldn’t find many tourist attractions around this location.");
    }
  }

  if (parts.length === 0) {
    parts.push(
      "I looked up your city but couldn’t fetch weather or places at the moment."
    );
  }

  return parts.join(" ");
}


function showLoading(show) {
  if (show) {
    loadingOverlay.classList.remove("hidden");
  } else {
    loadingOverlay.classList.add("hidden");
  }
}

// ---- BUTTON EVENTS ----
btnGo.addEventListener("click", () => tourismAgent("both"));
