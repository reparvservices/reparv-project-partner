import React, { useState, useEffect, useRef } from "react";
import { MapContainer, Marker, useMapEvents, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { FiCrosshair, FiSearch, FiX, FiMapPin } from "react-icons/fi";
import { useAuth } from "../../../store/auth";
import SatelliteTileLayer, {
  SATELLITE_MAX_ZOOM,
} from "../../map/SatelliteTileLayer";

/* ── Custom violet marker ─────────────────────────────────── */
const markerIcon = new L.DivIcon({
  className: "custom-marker",
  html: `
    <div style="
      position: relative; width: 30px; height: 30px;
      background: #5323DC; border-radius: 50% 50% 50% 0;
      transform: rotate(-45deg); border: 3px solid white;
      box-shadow: 0 2px 8px rgba(83,35,220,0.45);
    ">
      <div style="
        width: 12px; height: 12px; background: white;
        border-radius: 50%; position: absolute;
        top: 50%; left: 50%; transform: translate(-50%, -50%);
      "></div>
    </div>
  `,
  iconSize: [30, 30],
  iconAnchor: [15, 30],
  popupAnchor: [0, -30],
});

const geocodeCache = {};

/* ── Fly the map to a target. `n` changes on every request so the same place can be re-visited ── */
function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    map.flyTo(target.pos, target.zoom, { animate: true, duration: 1.0 });
  }, [target, map]);
  return null;
}

/* ── Fix the map size when its container changes (steps, modals, tabs) ── */
function ResizeFix() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 250);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

/* ── Pin code for a point (cached) ── */
async function reversePincode(lat, lng, URI) {
  try {
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (geocodeCache[key] !== undefined) return geocodeCache[key];
    const res = await fetch(`${URI}/api/map/reverse?lat=${lat}&lon=${lng}`);
    const data = await res.json();
    const pin = String(data?.address?.postcode || "").replace(/\s/g, "");
    geocodeCache[key] = pin;
    return pin;
  } catch {
    return "";
  }
}

function ClickHandler({ onPick }) {
  useMapEvents({ click(e) { onPick(e.latlng.lat, e.latlng.lng); } });
  return null;
}

const shortName = (r) => {
  if (r.suggest) return { title: r.title, sub: r.sub };
  const parts = String(r.display_name || "").split(",").map((x) => x.trim());
  return { title: parts.slice(0, 2).join(", "), sub: parts.slice(2).join(", ") };
};

/**
 * LocationPicker
 * One pin: click the map, drag the pin, search any address or place anywhere,
 * or use the device location. Changing state/city only moves the map view —
 * it never creates or removes the pin.
 *
 * Props:
 *   onChange  : fn({ latitude, longitude, pincode })
 *   state, city, pincode : used to centre the map
 *   latitude, longitude  : pre-set marker on edit
 */
export default function LocationPicker({
  onChange, state, city, pincode, latitude, longitude,
}) {
  const { URI } = useAuth();

  const [coords, setCoords] = useState(
    latitude && longitude ? [parseFloat(latitude), parseFloat(longitude)] : null
  );
  const [target, setTarget] = useState(
    coords ? { pos: coords, zoom: 15 } : null
  );

  /* Sync if the parent changes lat/lng (edit mode load, form reset) */
  useEffect(() => {
    if (latitude && longitude) {
      const next = [parseFloat(latitude), parseFloat(longitude)];
      setCoords((prev) => (prev && prev[0] === next[0] && prev[1] === next[1] ? prev : next));
    } else {
      setCoords(null);
    }
  }, [latitude, longitude]);

  /* Centre the map on the chosen area (view only — no pin) */
  const hasPin = !!coords;
  useEffect(() => {
    if (!city && !state && !pincode) return;
    const query = [pincode, city, state, "India"].filter(Boolean).join(", ");
    if (geocodeCache[query]) {
      setTarget({ pos: geocodeCache[query], zoom: pincode ? 14 : 12 });
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`${URI}/api/map/geocode?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((data) => {
          if (Array.isArray(data) && data.length > 0) {
            const c = [parseFloat(data[0].lat), parseFloat(data[0].lon)];
            geocodeCache[query] = c;
            setTarget({ pos: c, zoom: pincode ? 14 : 12 });
          }
        })
        .catch(() => {});
    }, 500);
    return () => { clearTimeout(t); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, state, pincode, URI]);

  /* Pin a point: update marker, form values, and fetch the pin code */
  const pinAt = async (lat, lng, knownPin) => {
    setCoords([lat, lng]);
    onChange({ latitude: lat, longitude: lng, pincode: knownPin || "" });
    if (!knownPin) {
      const pin = await reversePincode(lat, lng, URI);
      if (pin) onChange({ latitude: lat, longitude: lng, pincode: pin });
    }
  };

  /* ── Address search ── */
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState("");

  /* Suggestions while typing (debounced; a newer keystroke cancels older replies) */
  const typingTimer = useRef(null);
  const typingSeq = useRef(0);
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const onType = (value) => {
    setQuery(value);
    setSearchMsg("");
    clearTimeout(typingTimer.current);
    const seq = ++typingSeq.current;
    if (value.trim().length < 3) { setResults([]); return; }
    typingTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`${URI}/api/map/autocomplete?q=${encodeURIComponent(value.trim())}`);
        const data = await res.json();
        if (seq !== typingSeq.current) return;
        setResults(Array.isArray(data) ? data.map((d) => ({ ...d, suggest: true })) : []);
      } catch {
        /* suggestions are optional; Search still works */
      }
    }, 300);
  };

  const search = async (e) => {
    e?.preventDefault?.();
    clearTimeout(typingTimer.current);
    typingSeq.current++;
    const q = query.trim();
    if (q.length < 3) { setSearchMsg("Type at least 3 letters of the address, area or city."); setResults([]); return; }
    setSearching(true); setSearchMsg(""); setResults([]);
    try {
      const res = await fetch(`${URI}/api/map/geocode?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data.slice(0, 5) : [];
      if (!list.length) setSearchMsg("No place found. Try a nearby landmark or a bigger area, then move the pin.");
      setResults(list);
    } catch {
      setSearchMsg("Search is not available right now. You can still move the map and click to pin.");
    } finally {
      setSearching(false);
    }
  };

  const choose = async (picked) => {
    let r = picked;
    typingSeq.current++;
    setResults([]); setSearchMsg("");
    setQuery(shortName(picked).title);
    if (picked.suggest) {
      setSearching(true);
      try {
        const res = await fetch(`${URI}/api/map/place?id=${encodeURIComponent(picked.place_id)}`);
        if (!res.ok) throw new Error("place");
        r = await res.json();
      } catch {
        setSearchMsg("Couldn't open that place. Try Search, or tap the map to pin it.");
        return;
      } finally {
        setSearching(false);
      }
    }
    const lat = parseFloat(r.lat), lng = parseFloat(r.lon);
    setTarget({ pos: [lat, lng], zoom: 17 });
    pinAt(lat, lng, String(r.address?.postcode || "").replace(/\s/g, ""));
  };

  /* ── Device location ── */
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");

  const locate = () => {
    if (!navigator.geolocation) {
      setLocError("This browser can't share your location. Search an address or click the map to pin it instead.");
      return;
    }
    setLocError("");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords: here }) => {
        setTarget({ pos: [here.latitude, here.longitude], zoom: 17 });
        pinAt(here.latitude, here.longitude);
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setLocError(
          err.code === 1
            ? "Location permission was blocked. Allow it for this site, or search an address / click the map instead."
            : err.code === 3
              ? "Finding your location took too long. Try again, or search an address instead."
              : "Couldn't find your location. Search an address or click the map instead.",
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const clearPin = () => {
    setCoords(null);
    onChange({ latitude: "", longitude: "", pincode: "" });
  };

  const markerHandlers = {
    dragend(e) {
      const { lat, lng } = e.target.getLatLng();
      pinAt(lat, lng);
    },
  };

  const pinned = coords ? { lat: coords[0].toFixed(5), lng: coords[1].toFixed(5) } : null;

  return (
    <div className="w-full rounded-xl overflow-hidden border border-gray-200 shadow-sm bg-white">
      {/* Search bar — works for any place, not just the user's current city */}
      <div className="relative p-2.5 border-b border-gray-100 bg-white">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
            <input
              type="text"
              value={query}
              onChange={(e) => onType(e.target.value)}
              onKeyDown={(e) => {
                // Enter searches; it must never submit the property form this picker sits in
                if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); search(e); }
              }}
              placeholder="Search address, area or landmark (e.g. Dharampeth, Nagpur)"
              className="w-full h-10 rounded-lg border border-gray-200 pl-9 pr-8 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => { typingSeq.current++; setQuery(""); setResults([]); setSearchMsg(""); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <FiX size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={search}
            disabled={searching}
            className="h-10 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 disabled:opacity-70 cursor-pointer"
          >
            {searching ? "Searching…" : "Search"}
          </button>
        </div>

        {(results.length > 0 || searchMsg) && (
          <div className="absolute left-2.5 right-2.5 top-[52px] z-[1100] rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
            {results.map((r) => {
              const n = shortName(r);
              return (
                <button
                  type="button"
                  key={r.place_id}
                  onClick={() => choose(r)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-violet-50 cursor-pointer border-b last:border-b-0 border-gray-100"
                >
                  <FiMapPin className="mt-0.5 shrink-0 text-violet-600" size={14} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-800 truncate">{n.title}</span>
                    <span className="block text-xs text-gray-500 truncate">{n.sub}</span>
                  </span>
                </button>
              );
            })}
            {searchMsg && <p className="px-3 py-2 text-xs text-gray-600">{searchMsg}</p>}
          </div>
        )}
      </div>

      <div className="px-3 py-2 bg-violet-50 border-b border-violet-100 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-violet-600 shrink-0" />
        <span className="text-xs font-medium text-violet-700">
          {hasPin
            ? "Drag the pin or click the map to move it. Scroll or pinch to zoom."
            : "Search an address, or move the map anywhere and click to pin the property."}
        </span>
      </div>

      {/* Map */}
      <div className="relative z-10!" style={{ height: 300 }}>
        <MapContainer
          center={coords || [20.5937, 78.9629]}
          zoom={coords ? 15 : 5}
          maxZoom={SATELLITE_MAX_ZOOM}
          style={{ height: "100%", width: "100%" }}
        >
          <SatelliteTileLayer />
          <ResizeFix />
          <FlyTo target={target} />
          {coords && (
            <Marker position={coords} icon={markerIcon} draggable eventHandlers={markerHandlers} />
          )}
          <ClickHandler onPick={(lat, lng) => pinAt(lat, lng)} />
        </MapContainer>

        <button
          type="button"
          onClick={locate}
          disabled={locating}
          title="Pin my current location"
          className="absolute top-3 right-3 z-[1000] flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-gray-800 shadow-md ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-70 cursor-pointer"
        >
          <FiCrosshair size={14} className={locating ? "animate-spin" : ""} />
          {locating ? "Locating…" : "Use my location"}
        </button>
      </div>

      {locError && (
        <p className="border-t border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">{locError}</p>
      )}

      {pinned && (
        <div className="px-3 py-2 bg-white border-t border-gray-100 flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-400">Pinned:</span>
          <span className="text-xs font-mono text-gray-600">{pinned.lat}, {pinned.lng}</span>
          {pincode && (
            <span className="ml-auto text-xs font-medium text-violet-700 bg-violet-50 px-2 py-0.5 rounded-full">
              📍 {pincode}
            </span>
          )}
          <button
            type="button"
            onClick={clearPin}
            className={`${pincode ? "" : "ml-auto "}text-xs text-red-400 hover:text-red-600 transition-colors cursor-pointer`}
          >
            Clear pin
          </button>
        </div>
      )}
    </div>
  );
}
