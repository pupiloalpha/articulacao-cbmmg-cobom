// js/map.js - Mapa Leaflet + cálculo de distâncias (sempre com todas as camadas do banco)

class OfflineTileLayer extends L.TileLayer {
    createTile(coords, done) {
        const tile = document.createElement('img');
        tile.alt = '';
        tile.setAttribute('role', 'presentation');
        const tileUrl = this.getTileUrl(coords);
        const tileKey = `${this._url}_${coords.z}_${coords.x}_${coords.y}`;

        DB.getTile(tileKey).then(blob => {
            if (blob) {
                const objectURL = URL.createObjectURL(blob);
                tile.src = objectURL;
                tile.onload = () => { URL.revokeObjectURL(objectURL); done(null, tile); };
                tile.onerror = () => { URL.revokeObjectURL(objectURL); this._fetchFromNetwork(tileUrl, tileKey, tile, done); };
            } else {
                this._fetchFromNetwork(tileUrl, tileKey, tile, done);
            }
        }).catch(() => this._fetchFromNetwork(tileUrl, tileKey, tile, done));
        return tile;
    }

    _fetchFromNetwork(url, key, tile, done) {
        fetch(url).then(r => {
            if (!r.ok) throw new Error('Network error');
            return r.blob();
        }).then(blob => {
            DB.saveTile(key, blob).catch(() => {});
            const objectURL = URL.createObjectURL(blob);
            tile.src = objectURL;
            tile.onload = () => { URL.revokeObjectURL(objectURL); done(null, tile); };
            tile.onerror = () => { URL.revokeObjectURL(objectURL); done(new Error('Tile load fail'), tile); };
        }).catch(err => done(err, tile));
    }
}

function initMap() {
    map = L.map('map', {
        center: [-15.7934, -47.8822],
        zoom: 4,
        zoomControl: false,
        preferCanvas: true
    });

    const originIconSvg = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40">
  <path fill="#c0392b" stroke="#7b241c" stroke-width="1.2" d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.3 21.7 0 14 0z"/>
  <circle cx="14" cy="14" r="6" fill="#fff"/>
  <circle cx="14" cy="14" r="3.2" fill="#c0392b"/>
</svg>`);

    const destIconSvg = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40">
  <path fill="#2980b9" stroke="#1a5276" stroke-width="1.2" d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.3 21.7 0 14 0z"/>
  <circle cx="14" cy="14" r="6" fill="#fff"/>
  <circle cx="14" cy="14" r="3.2" fill="#2980b9"/>
</svg>`);

    const defaultMarkerSvg = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="25" height="41" viewBox="0 0 25 41">
  <path fill="#2a80b9" stroke="#1b4f72" stroke-width="1.2" d="M12.5 0C5.6 0 0 5.6 0 12.5c0 9.4 12.5 28.5 12.5 28.5S25 21.9 25 12.5C25 5.6 19.4 0 12.5 0z"/>
  <circle cx="12.5" cy="12.5" r="5" fill="#fff"/>
</svg>`);

    const originIcon = L.icon({
        iconUrl: `data:image/svg+xml,${originIconSvg}`,
        iconSize: [28, 40],
        iconAnchor: [14, 40],
        popupAnchor: [0, -36]
    });

    const destIcon = L.icon({
        iconUrl: `data:image/svg+xml,${destIconSvg}`,
        iconSize: [28, 40],
        iconAnchor: [14, 40],
        popupAnchor: [0, -36]
    });

    window.originIcon = originIcon;
    window.destIcon = destIcon;

    L.Icon.Default.mergeOptions({
        iconRetinaUrl: `data:image/svg+xml,${defaultMarkerSvg}`,
        iconUrl: `data:image/svg+xml,${defaultMarkerSvg}`,
        shadowUrl: ''
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.Control.ZoomExtended = L.Control.extend({
        onAdd: function () {
            const btn = L.DomUtil.create('button', 'leaflet-control-zoom-extended');
            btn.innerHTML = '⤡';
            btn.title = 'Zoom para todas as feições';
            L.DomEvent.on(btn, 'click', e => {
                L.DomEvent.stopPropagation(e);
                zoomToAllFeatures();
            });
            return btn;
        }
    });

    L.control.zoomExtended = function (opts) {
        return new L.Control.ZoomExtended(opts);
    };

    L.control.zoomExtended({ position: 'topright' }).addTo(map);

    map.on('dblclick', () => map.closePopup());
    map.on('click', e => {
        if (mapClickMode) {
            mapClickMode = false;
            const btn = document.getElementById('mapOriginBtn');
            if (btn) btn.textContent = '🎯 Ponto no Mapa';
            map.getContainer().style.cursor = '';
            setOrigin(e.latlng.lat, e.latlng.lng, 'Origem manual');
            map.setView([e.latlng.lat, e.latlng.lng], 15);
            calculateDistancesToAllFeatures(e.latlng.lat, e.latlng.lng);
        }
    });

    baseLayer = new OfflineTileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    });
    baseLayer.addTo(map);
}

function extractCoordinates(geometry) {
    const coords = [];
    if (geometry.type === 'Point') coords.push([geometry.coordinates[1], geometry.coordinates[0]]);
    else if (geometry.type === 'MultiPoint') geometry.coordinates.forEach(c => coords.push([c[1], c[0]]));
    else if (geometry.type === 'LineString') geometry.coordinates.forEach(c => coords.push([c[1], c[0]]));
    else if (geometry.type === 'MultiLineString') geometry.coordinates.forEach(line => line.forEach(c => coords.push([c[1], c[0]])));
    else if (geometry.type === 'Polygon') geometry.coordinates[0].forEach(c => coords.push([c[1], c[0]]));
    else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(poly => poly[0].forEach(c => coords.push([c[1], c[0]])));
    else if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(g => coords.push(...extractCoordinates(g)));
    return coords;
}

function zoomToAllFeatures() {
    const bounds = new L.LatLngBounds();
    let hasFeatures = false;

    for (const layerId in overlayLayers) {
        const layer = overlayLayers[layerId];
        if (!map.hasLayer(layer)) continue;

        // Wrapper FeatureGroup (cluster) e L.geoJSON ambos expõem getBounds()
        if (typeof layer.getBounds === 'function') {
            const b = layer.getBounds();
            if (b && b.isValid()) {
                bounds.extend(b);
                hasFeatures = true;
                continue;
            }
        }

        // Fallback (não deve ocorrer, mas garante robustez)
        if (typeof layer.eachLayer === 'function') {
            layer.eachLayer(l => {
                if (l.feature?.geometry) {
                    extractCoordinates(l.feature.geometry).forEach(c => {
                        bounds.extend(c);
                        hasFeatures = true;
                    });
                }
            });
        }
    }
    if (hasFeatures) map.fitBounds(bounds, { padding: [50, 50] });
    else map.setView([-15.7934, -47.8822], 4);
}

function getFeatureBBox(feature) {
    if (feature._bbox) return feature._bbox;
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    const processCoord = (c) => {
        if (!c || c.length < 2) return;
        const lng = c[0], lat = c[1];
        if (lng < minLng) minLng = lng;
        if (lat < minLat) minLat = lat;
        if (lng > maxLng) maxLng = lng;
        if (lat > maxLat) maxLat = lat;
    };
    const geom = feature.geometry;
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
        geom.coordinates[0].forEach(processCoord);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
        geom.coordinates.forEach(poly => {
            if (poly && Array.isArray(poly[0])) poly[0].forEach(processCoord);
        });
    }
    feature._bbox = [minLng, minLat, maxLng, maxLat];
    return feature._bbox;
}

// ============================================================
// CENTRAIS SAMU 192 — Lookup por município
// ------------------------------------------------------------
// O TopoJSON de macrorregião traz apenas UMA Central_SAMU_192 por
// macrorregião. Na RM de Belo Horizonte e no colar metropolitano
// existem 5 centrais distintas (BH, Divinópolis, Sete Lagoas,
// Contagem, Betim). Usamos o município (NM_MUN extraído do polígono
// de microrregião que contém o ponto) para determinar a central
// correta via tabela `data/samu/samu_centrais.json`.
// ============================================================

let _samuCentraisMap = null;     // Map<municipioNormalizado, {central, sede, municipio}>
let _samuCentraisPromise = null;

async function loadSamuCentrais() {
    if (_samuCentraisMap) return _samuCentraisMap;
    if (_samuCentraisPromise) return _samuCentraisPromise;

    _samuCentraisPromise = (async () => {
        try {
            const res = await fetch('./data/samu/samu_centrais.json');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const map = new Map();

            for (const [centralKey, info] of Object.entries(data)) {
                const central = info.central || centralKey;
                const sede = info.sede || '';
                for (const mun of (info.municipios || [])) {
                    map.set(normalizeStr(mun), { central, sede, municipio: mun });
                }
            }

            console.log(`[SAMU] ${map.size} municípios mapeados em ${Object.keys(data).length} centrais.`);
            _samuCentraisMap = map;
            return map;
        } catch (e) {
            console.warn('[SAMU] Falha ao carregar tabela de centrais:', e);
            _samuCentraisMap = new Map();
            return _samuCentraisMap;
        }
    })();

    return _samuCentraisPromise;
}

/**
 * Retorna { central, sede, municipio } ou null.
 * Aceita nome com/sem acento — normalização por normalizeStr().
 */
function getSamuCentralForMunicipio(munName) {
    if (!_samuCentraisMap || !munName) return null;
    return _samuCentraisMap.get(normalizeStr(munName)) || null;
}

// ============================================================
// RESOLUÇÃO DA CENTRAL SAMU 192 — ESTRATÉGIA EM CAMADAS
// ------------------------------------------------------------
// A tabela samu_centrais.json mapeia apenas 5 centrais metropolitanas
// (BH, Contagem, Betim, Sete Lagoas, Divinópolis). Para atribuir a
// central correta a um ponto, seguimos esta ordem:
//
//   1) Reverse geocoding (Nominatim) com cache persistente — devolve
//      o MUNICÍPIO REAL do ponto, com malha atualizada.
//   2) Polígono de microrregião (NM_MUN) — malha local, pode estar
//      desatualizada ou incompleta.
//   3) Macrorregião — fallback com Central_SAMU_192 genérica.
//
// O cache em localStorage tem TTL de 90 dias e limite de 500 entradas
// (eviction FIFO) para não estourar quota.
// ============================================================

const _reverseGeocodeCache = new Map();
const REVERSE_GEOCODE_CACHE_KEY = 'reverse_geocode_cache_v1';
const REVERSE_GEOCODE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias
const REVERSE_GEOCODE_MAX_ENTRIES = 500;
let _reverseGeocodeCacheLoaded = false;

function _loadReverseGeocodeCache() {
    if (_reverseGeocodeCacheLoaded) return;
    _reverseGeocodeCacheLoaded = true;
    try {
        const stored = localStorage.getItem(REVERSE_GEOCODE_CACHE_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        const now = Date.now();
        for (const [key, val] of Object.entries(parsed)) {
            if (val && val.mun && (now - val.ts) < REVERSE_GEOCODE_TTL_MS) {
                _reverseGeocodeCache.set(key, val);
            }
        }
        console.log(`[SAMU] Cache de reverse geocoding carregado: ${_reverseGeocodeCache.size} entradas válidas.`);
    } catch (e) {
        console.warn('[SAMU] Falha ao carregar cache de reverse geocoding:', e);
    }
}

function _saveReverseGeocodeCache() {
    try {
        const obj = {};
        _reverseGeocodeCache.forEach((val, key) => { obj[key] = val; });
        localStorage.setItem(REVERSE_GEOCODE_CACHE_KEY, JSON.stringify(obj));
    } catch (e) {
        console.warn('[SAMU] Falha ao salvar cache de reverse geocoding:', e);
    }
}

/**
 * Reverse geocoding com cache — devolve o nome do município do ponto.
 * Coordenadas arredondadas para 3 casas decimais (~100 m) para
 * maximizar reuso sem perder precisão em área urbana.
 *
 * Retorna string ou null.
 */
async function getCachedReverseGeocodeMunicipality(lat, lng) {
    if (!navigator.onLine) return null;
    _loadReverseGeocodeCache();

    const key = `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
    const cached = _reverseGeocodeCache.get(key);
    if (cached && (Date.now() - cached.ts) < REVERSE_GEOCODE_TTL_MS) {
        return cached.mun;
    }

    const mun = await reverseGeocodeCity(lat, lng);
    if (mun) {
        _reverseGeocodeCache.set(key, { mun, ts: Date.now() });

        // Eviction FIFO quando passa do limite
        if (_reverseGeocodeCache.size > REVERSE_GEOCODE_MAX_ENTRIES) {
            const firstKey = _reverseGeocodeCache.keys().next().value;
            _reverseGeocodeCache.delete(firstKey);
        }
        _saveReverseGeocodeCache();
    }
    return mun;
}

/**
 * Resolve a Central SAMU 192 aplicando a estratégia em camadas.
 * Retorna { central, sede, municipio, fonte } ou null.
 *
 * @param {number} lat
 * @param {number} lng
 * @param {Array}  containingPolygons  resultado já calculado de
 *                                     checkPolygonContainment (evita reexecução)
 */
async function resolveSamuCentralForPoint(lat, lng, containingPolygons) {
    // ---------- Camada 1: reverse geocoding (município real) ----------
    const munFromGeocode = await getCachedReverseGeocodeMunicipality(lat, lng);
    if (munFromGeocode) {
        const info = getSamuCentralForMunicipio(munFromGeocode);
        if (info) {
            return {
                central: info.central,
                sede: info.sede || '',
                municipio: munFromGeocode,
                fonte: 'municipio-geocode'
            };
        }
    }

    // ---------- Camada 2: polígono de microrregião (NM_MUN) ----------
    const micro = (containingPolygons || []).find(p => p.classification === 'MICRORREGIAO');
    if (micro?.municipioName) {
        const info = getSamuCentralForMunicipio(micro.municipioName);
        if (info) {
            return {
                central: info.central,
                sede: info.sede || '',
                municipio: micro.municipioName,
                fonte: 'municipio-poligono'
            };
        }
    }

    // ---------- Camada 3: fallback genérico da macrorregião ----------
    const macro = (containingPolygons || []).find(p => p.classification === 'MACRORREGIAO');
    if (macro?.centralSamu192) {
        return {
            central: macro.centralSamu192,
            sede: macro.municipioSedeCentral192 || '',
            municipio: munFromGeocode || micro?.municipioName || null,
            fonte: 'macrorregiao'
        };
    }

    return null;
}

async function checkPolygonContainment(lat, lng, providedLayers = null) {
    const point = turf.point([lng, lat]);
    const containingPolygons = [];
    const allLayers = providedLayers || await DB.getLayers();

    for (const layerData of allLayers) {
        if (!layerData?.geojson?.features) continue;
        for (const feature of layerData.geojson.features) {
            if (feature.geometry.type !== 'Polygon' && feature.geometry.type !== 'MultiPolygon') continue;

            // Pré-filtro Bounding Box: descarta rapidamente polígonos distantes sem chamar Turf
            const [minLng, minLat, maxLng, maxLat] = getFeatureBBox(feature);
            if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;

            try {
                const polygonFeature = turf.feature(feature.geometry);
                if (!turf.booleanPointInPolygon(point, polygonFeature)) continue;

                const classification = typeof getFeatureClassification === 'function' ? getFeatureClassification(feature) : null;
                const props = feature.properties || {};
                let featureName = 'Sem nome';
                let municipioName = null;

                if (classification === 'MACRORREGIAO') {
                    featureName = props.Macrorregiao_Saude ||
                        props['Regionalização pop. 2025 — RegionalizaçãoMG2025_Macrorregião de Saúde'] ||
                        props['Macrorregião de Saúde'] ||
                        props.name || 'Macrorregião';
                } else if (classification === 'MICRORREGIAO') {
                    featureName = props['Regionalização pop. 2025 — RegionalizaçãoMG2025_Microrregião de Saúde'] ||
                        props['Microrregião de Saúde'] ||
                        props.NM_RGI || props.name || 'Microrregião';
                    // Município associado a este polígono (chave para lookup SAMU)
                    municipioName = props.NM_MUN || props['Município Sede'] || null;
                } else {
                    featureName = props.name || props.NM_MUN || props.Field3 || 'Sem nome';
                }

                containingPolygons.push({
                    layerName: layerData.name,
                    featureName,
                    classification,
                    properties: props,
                    municipioName,
                    centralSamu192: props.Central_SAMU_192 || null,
                    municipioSedeCentral192: props.Municipio_Sede_Central_192 || null
                });
            } catch (e) {
                console.warn('Erro contenção polígono:', e);
            }
        }
    }
    return containingPolygons;
}

// Token de cancelamento — evita recomputar briefing em drags/GPS sucessivos
let _originBriefingToken = 0;

/**
 * Constrói o "briefing operacional" da origem:
 *  - Responsabilidade BM (polígono de articulação)
 *  - Unidade BM mais próxima (ponto)
 *  - Macrorregião / Microrregião de Saúde (polígonos)
 *  - Hospital/UPA de referência mais próxima
 *  - Hidrante mais próximo
 *  - Evento de fogo mais próximo (centroide do polígono)
 */
async function buildOriginBriefing(lat, lng) {
    const originPoint = turf.point([lng, lat]);
    const allLayers = await DB.getLayers();

    // --- Polígonos que contêm o ponto (reaproveitando allLayers) ---
    const containing = await checkPolygonContainment(lat, lng, allLayers);

    const bmArticulation = containing.find(p =>
        p.layerName && (
            p.layerName.toLowerCase().includes('articula') ||
            p.layerName.toLowerCase().includes('cbmmg') ||
            p.layerName.toLowerCase().includes('bombeiro')
        )
    ) || null;

    // --- Vizinhos mais próximos (uma passada única) ---
    let nearestUnit     = null;  // UNIDADE_BM
    let nearestHospital = null;  // HOSPITAL / UPA
    let nearestHidrante = null;  // HIDRANTE
    let nearestFogo     = null;  // EVENTO_FOGO

    const classify = (typeof getFeatureClassification === 'function')
        ? getFeatureClassification
        : () => 'OTHER';
    const checkUpa = (typeof isUPA === 'function')
        ? isUPA
        : () => false;

    for (const layer of allLayers) {
        if (!layer?.geojson?.features) continue;

        for (const f of layer.geojson.features) {
            const classification = classify(f);
            if (classification === 'OTHER' || classification === 'MUNICIPIO') continue;

            // Só consideramos UNIDADE_BM / HOSPITAL / HIDRANTE via ponto,
            // EVENTO_FOGO via centroide do polígono.
            let coord = null;
            if (f.geometry?.type === 'Point') {
                coord = { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
            } else if (classification === 'EVENTO_FOGO' &&
                       (f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon')) {
                try {
                    const c = turf.center(f);
                    coord = { lng: c.geometry.coordinates[0], lat: c.geometry.coordinates[1] };
                } catch (_) { /* ignora */ }
            }
            if (!coord) continue;

            const distKm = turf.distance(originPoint,
                turf.point([coord.lng, coord.lat]),
                { units: 'kilometers' });

            if (classification === 'UNIDADE_BM') {
                if (!nearestUnit || distKm < nearestUnit.distance) {
                    nearestUnit = {
                        distance: distKm,
                        coord,
                        name: f.properties?.name
                            || f.properties?.['Nome da Unidade']
                            || 'Unidade BM',
                        ueop: f.properties?.UEOP || f.properties?.['BBM / CIA IND'] || '',
                        layerName: layer.name
                    };
                }
            } else if (classification === 'HOSPITAL') {
                if (!nearestHospital || distKm < nearestHospital.distance) {
                    const upa = checkUpa(f);
                    nearestHospital = {
                        distance: distKm,
                        coord,
                        isUpa: upa,
                        name: f.properties?.['Nome do Hospital']
                            || f.properties?.name
                            || (upa ? 'UPA' : 'Hospital'),
                        municipio: f.properties?.Município
                            || f.properties?.Municipio
                            || ''
                    };
                }
            } else if (classification === 'HIDRANTE') {
                if (!nearestHidrante || distKm < nearestHidrante.distance) {
                    nearestHidrante = {
                        distance: distKm,
                        coord,
                        name: f.properties?.numHidrante
                            || f.properties?.codigo_hidrante
                            || f.properties?.codigo
                            || 's/n',
                        tipo: f.properties?.tipo || 'Hidrante',
                        endereco: f.properties?.endereco || ''
                    };
                }
            } else if (classification === 'EVENTO_FOGO') {
                if (!nearestFogo || distKm < nearestFogo.distance) {
                    nearestFogo = {
                        distance: distKm,
                        coord,
                        id: f.properties?.id_evento,
                        status: f.properties?.status_evento || '',
                        municipio: f.properties?.municipio || ''
                    };
                }
            }
        }
    }

    // ---------- Open-Meteo: condições atuais na origem ----------
    let weather = null;
    try {
        if (typeof fetchOpenMeteoWeather === 'function') {
            weather = await fetchOpenMeteoWeather(lat, lng);
        }
    } catch (e) {
        console.warn('Falha ao obter Open-Meteo:', e);
    }

    return {
        bmArticulation,
        nearestUnit,
        nearestHospital,
        nearestHidrante,
        nearestFogo,
        weather
    };
}

// ===========================================================================
// ÍCONES SVG DO BRIEFING DA ORIGEM
// ---------------------------------------------------------------------------
// Antes: emojis (🚒 🚨 🏥 💧 🔥) — renderização inconsistente entre SOs,
// sem controle de cor, aspecto "informal" para ambiente operacional.
//
// Agora: SVG stroke-based (Feather-style) em currentColor, permitindo
// tintura por categoria via CSS variable --icon-color. Cada ícone carrega
// sua cor institucional, reforçando a leitura rápida em sala de operação.
// ===========================================================================
const ORIGIN_BRIEF_ICONS = {
    // Cabeçalho — pin institucional vermelho
    pin: {
        color: '#8e1b1b',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>'
    },
    // Responsabilidade BM — escudo com check
    shield: {
        color: '#c0392b',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>'
    },
    // Unidade BM mais próxima — caminhão de bombeiros
    truck: {
        color: '#c0392b',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="6" width="14" height="11" rx="1.5"/><path d="M15 9h4l3 3v5h-7V9z"/><circle cx="6.5" cy="18.5" r="1.8"/><circle cx="17.5" cy="18.5" r="1.8"/></svg>'
    },
    // Hospital / UPA — cruz médica
    hospital: {
        color: '#2980b9',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>'
    },
    // Hidrante — gota d'água
    droplet: {
        color: '#2e86c1',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>'
    },
    // Evento de fogo — chama
    flame: {
        color: '#e67e22',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>'
    },
    // Aviso (fora de polígonos) — triângulo de alerta
    alert: {
        color: '#e67e22',
        svg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    },
    // Botão de rota — seta de navegação (fill, herda currentColor)
    route: {
        svg: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="none" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>'
    }
};

function _fmtDistance(km) {
    if (km == null || !Number.isFinite(km)) return '';
    if (km < 1) return `${Math.round(km * 1000)} m`;
    if (km < 10) return `${km.toFixed(2)} km`;
    return `${km.toFixed(1)} km`;
}

/**
 * Renderiza uma linha do briefing com ícone SVG temático, rótulo,
 * valor destacado, distância opcional e botão de rota (quando aplicável).
 *
 * @param {string} iconKey          Chave em ORIGIN_BRIEF_ICONS
 * @param {string} label            Rótulo (ex.: "Hidrante mais próximo")
 * @param {string} value            Valor pré-escapado (HTML-safe)
 * @param {string} [distanceText]   Distância formatada ("1.2 km")
 * @param {string} [extraClass]     Ex.: 'origin-brief-muted'
 * @param {Object} [route]          { coord:{lat,lng}, name, reverseRoute }
 */
function _briefRow(iconKey, label, value, distanceText = '', extraClass = '', route = null) {
    if (!value) return '';

    const iconDef = ORIGIN_BRIEF_ICONS[iconKey] || ORIGIN_BRIEF_ICONS.pin;

    const dist = distanceText
        ? `<span class="origin-brief-distance">${distanceText}</span>`
        : '';

    let routeBtn = '';
    if (route && route.coord) {
        const routeName = escapeHtml(String(route.name || 'Destino'));
        const reverse = !!route.reverseRoute;
        routeBtn = `
            <button type="button" class="btn-brief-route"
                    title="Calcular rota"
                    aria-label="Calcular rota até ${routeName}"
                    data-cobom-action="route-to"
                    data-lng="${route.coord.lng}"
                    data-lat="${route.coord.lat}"
                    data-name="${routeName}"
                    data-reverse="${reverse}">
                ${ORIGIN_BRIEF_ICONS.route.svg}
            </button>`;
    }

    return `
        <div class="origin-brief-row">
            <span class="origin-brief-icon"
                  style="--icon-color: ${iconDef.color};"
                  aria-hidden="true">${iconDef.svg}</span>
            <div class="origin-brief-text">
                <div class="origin-brief-label">${label}</div>
                <div class="origin-brief-value-row">
                    <span class="origin-brief-value ${extraClass}">${value}</span>
                    ${dist}
                    ${routeBtn}
                </div>
            </div>
        </div>`;
}

async function updateOriginPopup(lat, lng, description) {
    if (!originMarker) return;

    const token = ++_originBriefingToken;
    const safeDesc = (typeof escapeHtml === 'function')
        ? escapeHtml(description || 'Origem')
        : (description || 'Origem');

    const pinSvg = ORIGIN_BRIEF_ICONS.pin.svg;

    // -------------------------------------------------------------------
    // 1) Estado "carregando" — header com SVG + spinner CSS (sem emoji)
    // -------------------------------------------------------------------
    originMarker.setPopupContent(`
        <div class="origin-brief">
            <div class="origin-brief-header">
                <span class="origin-brief-header-icon" aria-hidden="true">${pinSvg}</span>
                <div class="origin-brief-header-content">
                    <div class="origin-brief-header-eyebrow">Origem definida</div>
                    <div class="origin-brief-header-title">${safeDesc}</div>
                    <div class="origin-brief-header-coords">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
                </div>
            </div>
            <div class="origin-brief-loading">
                <span class="origin-brief-spinner" aria-hidden="true"></span>
                Analisando entorno operacional…
            </div>
        </div>
    `);
    originMarker.openPopup();

    // -------------------------------------------------------------------
    // 2) Cálculo assíncrono
    // -------------------------------------------------------------------
    let briefing;
    try {
        briefing = await buildOriginBriefing(lat, lng);
    } catch (e) {
        console.warn('Falha ao montar briefing da origem:', e);
        briefing = null;
    }

    if (token !== _originBriefingToken) return;
    if (!originMarker) return;

    const esc = (typeof escapeHtml === 'function')
        ? escapeHtml
        : (s => String(s == null ? '' : s));

    let html = `
        <div class="origin-brief">
            <div class="origin-brief-header">
                <span class="origin-brief-header-icon" aria-hidden="true">${pinSvg}</span>
                <div class="origin-brief-header-content">
                    <div class="origin-brief-header-eyebrow">Origem definida</div>
                    <div class="origin-brief-header-title">${safeDesc}</div>
                    <div class="origin-brief-header-coords">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
                </div>
            </div>
            <div class="origin-brief-body">`;

    if (!briefing) {
        html += `<div class="origin-brief-muted" style="padding:10px 0;">Não foi possível analisar o entorno.</div>`;
    } else {
        // --- Responsabilidade territorial BM ---
        if (briefing.bmArticulation) {
            html += _briefRow('shield', 'Responsabilidade BM',
                esc(briefing.bmArticulation.featureName),
                esc(briefing.bmArticulation.layerName || ''));
        } else {
            html += _briefRow('alert', 'Responsabilidade BM',
                'Fora de polígonos mapeados', '', 'origin-brief-muted');
        }

        // --- Unidade BM mais próxima (rota Unidade → origem) ---
        if (briefing.nearestUnit) {
            html += _briefRow('truck', 'Unidade BM mais próxima',
                esc(briefing.nearestUnit.name),
                _fmtDistance(briefing.nearestUnit.distance),
                '',
                {
                    coord: briefing.nearestUnit.coord,
                    name: briefing.nearestUnit.name,
                    reverseRoute: true
                });
        }

        // --- Hospital / UPA de referência (rota origem → hospital) ---
        if (briefing.nearestHospital) {
            const tipo = briefing.nearestHospital.isUpa ? 'UPA' : 'Hospital';
            html += _briefRow('hospital', `${tipo} de referência mais próxima`,
                esc(briefing.nearestHospital.name),
                _fmtDistance(briefing.nearestHospital.distance),
                '',
                {
                    coord: briefing.nearestHospital.coord,
                    name: briefing.nearestHospital.name,
                    reverseRoute: false
                });
        }

        // --- Hidrante mais próximo ---
        if (briefing.nearestHidrante) {
            html += _briefRow('droplet', 'Hidrante mais próximo',
                `Hidrante ${esc(briefing.nearestHidrante.name)}`,
                _fmtDistance(briefing.nearestHidrante.distance),
                '',
                {
                    coord: briefing.nearestHidrante.coord,
                    name: `Hidrante ${briefing.nearestHidrante.name}`,
                    reverseRoute: false
                });
        }

        // --- Evento de fogo mais próximo ---
        if (briefing.nearestFogo) {
            html += _briefRow('flame', 'Evento de fogo mais próximo',
                `Evento #${esc(briefing.nearestFogo.id ?? '-')}` +
                (briefing.nearestFogo.status ? ` • ${esc(briefing.nearestFogo.status)}` : ''),
                _fmtDistance(briefing.nearestFogo.distance),
                '',
                {
                    coord: briefing.nearestFogo.coord,
                    name: `Evento #${briefing.nearestFogo.id ?? '-'}`,
                    reverseRoute: false
                });
        } else {
            html += _briefRow('flame', 'Evento de fogo mais próximo',
                'Nenhum evento em MG', '', 'origin-brief-muted');
        }

        // --- Condições meteorológicas (Open-Meteo) ---
        if (briefing.weather) {
            const w = briefing.weather;
            const desc = (typeof describeWeatherCode === 'function')
                ? describeWeatherCode(w.weatherCode)
                : { label: '—', icon: 'cloud', color: '#7f8c8d' };

            const temp = w.temperature != null ? `${w.temperature.toFixed(1)}°C` : '—';
            const wind = w.windSpeed != null ? `${w.windSpeed.toFixed(0)} km/h` : '';
            const windDir = w.windDirection != null ? `${w.windDirection.toFixed(0)}°` : '';
            const rain = w.precipitation != null ? `${w.precipitation.toFixed(1)} mm` : '';

            const weatherValue = `${desc.label} • ${temp}` +
                (wind ? ` • Vento ${wind}${windDir ? ' ' + windDir : ''}` : '') +
                (rain && w.precipitation > 0 ? ` • Chuva ${rain}` : '');

            // Alerta de tempestade: CAPE alto ou código WMO de tempestade
            const isStorm = (w.cape != null && w.cape > 1000) ||
                            (w.weatherCode >= 95) ||
                            (w.windGusts != null && w.windGusts > 60);

            if (isStorm) {
                html += _briefRow('zap', '⚠️ Alerta meteorológico',
                    'Condições favoráveis a tempestade',
                    '', 'origin-brief-muted');
            }

            html += _briefRow(desc.icon, 'Condições atuais',
                weatherValue, '', '', null);
        }
    }

    html += `</div></div>`;

    originMarker.setPopupContent(html);
    originMarker.openPopup();
}

function setOrigin(lat, lng, description, options = {}) {
    const { silent = false } = options;

    if (originMarker) {
        // Reutiliza o marker existente — evita removeLayer + recriação
        // (que causava flicker visual em atualizações rápidas de GPS).
        originMarker.setLatLng([lat, lng]);
    } else {
        originMarker = L.marker([lat, lng], {
            draggable: true,
            icon: window.originIcon
        }).addTo(map);

        originMarker.bindPopup(
            `<b>Origem:</b> ${description}<br>Arraste para ajustar.`,
            {
                className: 'feature-popup origin-brief-popup',
                maxWidth: 420,
                minWidth: 300,
                maxHeight: 420,
                closeButton: true,
                autoPanPadding: [40, 60]
            }
        );

        originMarker.on('dragend', () => {
            const pos = originMarker.getLatLng();
            const desc = (currentSearchResult && currentSearchResult.address) || description;
            currentSearchResult = { lat: pos.lat, lng: pos.lng, address: desc };
            calculateDistancesToAllFeatures(pos.lat, pos.lng);
            updateOriginPopup(pos.lat, pos.lng, desc);
        });
    }

    currentSearchResult = { lat, lng, address: description };

    // silent = true → só move o marker, não toca em popup nem dispara briefing.
    // Usado pelo rastreamento GPS contínuo para atualizações intermediárias.
    if (!silent) {
        updateOriginPopup(lat, lng, description);
    }
}

let currentRouteRequestId = 0;

async function calculateDistancesToAllFeatures(originLat, originLng) {
    const distanceContainer = document.getElementById('distanceResults');
    if (!distanceContainer) return;

    const reqId = ++currentRouteRequestId;

    // Carrega tabela de centrais SAMU (idempotente, fetch único)
    await loadSamuCentrais();

    const allLayers = await DB.getLayers();
    const containingPolygons = await checkPolygonContainment(originLat, originLng, allLayers);
    const originPoint = turf.point([originLng, originLat]);
    const unitResults = [];
    const hospitalResults = [];

    for (const layerData of allLayers) {
        if (!layerData?.geojson?.features) continue;
        for (const feature of layerData.geojson.features) {
            if (feature.geometry.type !== 'Point') continue;
            const classification = typeof getFeatureClassification === 'function' ? getFeatureClassification(feature) : 'OTHER';
            if (classification === 'MUNICIPIO') continue;

            const coords = feature.geometry.coordinates;
            const distanceKm = turf.distance(originPoint, turf.point(coords), { units: 'kilometers' });
            const props = feature.properties || {};
            const name = props.name || props['Nome do Hospital'] || 'Ponto';

            const item = {
                layerName: layerData.name,
                featureName: name,
                distanceKm,
                destination: coords,
                classification,
                subtitle: ''
            };

            if (classification === 'HOSPITAL') {
                item.subtitle = props.Município || props.Municipio || props['Macrorregião de Saúde'] || layerData.name;
                hospitalResults.push(item);
            } else if (classification === 'UNIDADE_BM') {
                item.subtitle = props.UEOP || props.COB || layerData.name;
                unitResults.push(item);
            }
        }
    }

    unitResults.sort((a, b) => a.distanceKm - b.distanceKm);
    hospitalResults.sort((a, b) => a.distanceKm - b.distanceKm);

    // Candidatos pela linha reta; a ordem final é pela rota por vias (uma consulta OSRM).
    distanceContainer.innerHTML = '<div class="dispatch-panel"><p style="padding:8px; font-size:12px; color:#666;">Calculando distâncias pelas vias...</p></div>';
    const ranked = await rankByRoadDistance(originLat, originLng,
        unitResults.slice(0, 20), hospitalResults.slice(0, 6));
    if (reqId !== currentRouteRequestId) return;
    const roadOk = ranked.roadOk;
    const topUnits = ranked.units.slice(0, 10);        // 10 unidades, ordem pela rota
    const topHospitals = ranked.hospitals.slice(0, 3); // 3 hospitais, ordem pela rota

    let html = '<div class="dispatch-panel">';

    // ============================================================
    // Responsabilidade Territorial: apenas Articulação BM + Central SAMU 192
    // ============================================================
    const bmArticulation = containingPolygons.find(p =>
        p.layerName && (
            p.layerName.toLowerCase().includes('articula') ||
            p.layerName.toLowerCase().includes('cbmmg') ||
            p.layerName.toLowerCase().includes('bombeiro')
        )
    );

    // Resolve a Central SAMU 192 com estratégia em camadas:
         //   1) reverse geocoding (município real, com cache)
        //   2) polígono de microrregião (NM_MUN)
        //   3) fallback genérico da macrorregião
	    const samuInfo = await resolveSamuCentralForPoint(
	        originLat,
	        originLng,
	        containingPolygons
	    );

    let jurisdictionHtml = '';

        if (bmArticulation) {
        jurisdictionHtml += `
            <div class="jurisdiction-item jurisdiction-bm">
                <span class="jurisdiction-icon">${svgIcon('truck', 18)}</span>
                <div class="jurisdiction-text">
                    <span class="jurisdiction-name">${bmArticulation.featureName}</span>
                    <small class="jurisdiction-layer">Unidade da Articulação BM</small>
                </div>
                <span class="jurisdiction-badge-bm">BM</span>
            </div>`;
    } else {
        jurisdictionHtml += `
            <div class="jurisdiction-item jurisdiction-empty">
                <span class="jurisdiction-icon">${svgIcon('alert', 18)}</span>
                <div class="jurisdiction-text"><span class="jurisdiction-name">Fora de polígonos mapeados</span></div>
            </div>`;
    }

    if (samuInfo) {
        const esc = (typeof escapeHtml === 'function')
            ? escapeHtml
            : (s => String(s == null ? '' : s));

        const fonteLabel = samuInfo.fonte === 'municipio-geocode'
            ? svgIcon('globe', 11) + ' Município confirmado'
            : samuInfo.fonte === 'municipio-poligono'
                ? svgIcon('map', 11) + ' Município (base territorial)'
                : svgIcon('compass', 11) + ' Macrorregião (genérico)';

        const sedeTxt = samuInfo.sede
            ? ` • Sede: ${esc(samuInfo.sede)}`
            : '';

        jurisdictionHtml += `
            <div class="jurisdiction-item jurisdiction-samu">
                <span class="jurisdiction-icon">${svgIcon('phone', 18)}</span>
                <div class="jurisdiction-text">
                    <span class="jurisdiction-name">${esc(samuInfo.central)}</span>
                    <small class="jurisdiction-layer">
                        Central SAMU 192${sedeTxt}
                    </small>
                    <small class="jurisdiction-source">${fonteLabel}</small>
                </div>
                <span class="jurisdiction-badge-samu">192</span>
            </div>`;
    }

    html += `
        <div class="dispatch-jurisdiction-card">
            <div class="dispatch-jurisdiction-title">${svgIcon('truck', 14)} Responsabilidade Territorial</div>
            <div class="dispatch-jurisdiction-list">${jurisdictionHtml}</div>
        </div>`;

    // ===== Unidades BM (Top 10) =====
    // Direção da rota: Unidade → Local pesquisado (a viatura sai da Unidade)
    html += `
        <div class="dispatch-section-header">
            <span class="dispatch-section-title">${svgIcon('truck', 14)} Unidades BM mais próximas pela rota (Top 10)</span>
            <span class="dispatch-section-hint">clique para rota</span>
        </div>
        <div class="dispatch-units-list">`;

    if (topUnits.length === 0) {
        html += '<p style="padding:8px; font-size:12px; color:#666;">Nenhuma unidade BM encontrada.</p>';
    } else {
        topUnits.forEach((res, i) => {
            const straightKm = res.distanceKm.toFixed(2);
            const isTop3 = i < 3;
            const initialBadge = res.route
                ? etaReadyBadge(res.route)
                : (isTop3 && !roadOk)
                    ? `<span class="eta-badge-loading" id="eta-badge-unit-${i}">${svgIcon('clock', 11)} Calculando...</span>`
                    : `<span class="eta-badge-straight">${svgIcon('arrow-right', 11)} ${straightKm} km (reta)</span>`;

            const safeName = escapeHtml(res.featureName);
            const safeSubtitle = escapeHtml(res.subtitle);
            const recBadge = i === 0
                ? `<span class="dispatch-badge-rec">${svgIcon('star', 10)} RECOMENDADA</span>`
                : '';
            const gmapUrl = `https://www.google.com/maps/dir/?api=1&destination=${res.destination[1]},${res.destination[0]}`;
            html += `
                <div class="dispatch-unit-card ${i === 0 ? 'card-top-rec' : ''}" id="dispatch-unit-card-${i}"
                     data-cobom-action="focus-feature"
                     data-lng="${res.destination[0]}"
                     data-lat="${res.destination[1]}"
                     data-name="${safeName}"
                     data-distance="${res.distanceKm}"
                     data-reverse="true">
                    <div class="dispatch-unit-header">
                        <div class="dispatch-unit-name">
                            <span class="dispatch-unit-rank">#${i + 1}</span> ${safeName}
                        </div>
                        <div style="display:flex; gap:4px; align-items:center;">
                            ${recBadge}
                            <button type="button" class="btn-external-nav"
                                    title="Abrir no Google Maps/GPS"
                                    data-cobom-action="open-external"
                                    data-url="${escapeHtml(gmapUrl)}">${svgIcon('compass', 11)} GPS</button>
                        </div>
                    </div>
                    <div class="dispatch-unit-details">
                        <span>${safeSubtitle}</span>
                        <div id="eta-container-unit-${i}">${initialBadge}</div>
                    </div>
                </div>`;
        });
    }
    html += `</div>`;

    // ===== Hospitais (Top 3) =====
    // Direção da rota: Local pesquisado → Hospital (paciente/vítima é transportado até o hospital)
    html += `
        <div class="dispatch-section-header" style="margin-top:14px;">
            <span class="dispatch-section-title">${svgIcon('hospital', 14)} Hospitais de Referência (Top 3)</span>
            <span class="dispatch-section-hint">clique para rota</span>
        </div>
        <div class="dispatch-units-list">`;

    if (topHospitals.length === 0) {
        html += '<p style="padding:8px; font-size:12px; color:#666;">Nenhum hospital encontrado.</p>';
    } else {
        topHospitals.forEach((res, i) => {
            const initialBadge = res.route
                ? etaReadyBadge(res.route)
                : roadOk
                    ? `<span class="eta-badge-straight">${svgIcon('arrow-right', 11)} ${res.distanceKm.toFixed(2)} km (reta)</span>`
                    : `<span class="eta-badge-loading" id="eta-badge-hosp-${i}">${svgIcon('clock', 11)} Calculando...</span>`;
            const hospGmapUrl = `https://www.google.com/maps/dir/?api=1&destination=${res.destination[1]},${res.destination[0]}`;
            const recHospBadge = i === 0
                ? `<span class="dispatch-badge-rec">${svgIcon('star', 10)} RECOMENDADO</span>`
                : '';

            const safeName = escapeHtml(res.featureName);
            const safeSubtitle = escapeHtml(res.subtitle);

            html += `
                <div class="dispatch-unit-card ${i === 0 ? 'card-top-rec' : ''}" id="dispatch-hosp-card-${i}"
                     data-cobom-action="focus-feature"
                     data-lng="${res.destination[0]}"
                     data-lat="${res.destination[1]}"
                     data-name="${safeName}"
                     data-distance="${res.distanceKm}"
                     data-reverse="false">
                    <div class="dispatch-unit-header">
                        <div class="dispatch-unit-name">
                            <span class="dispatch-unit-rank">#${i + 1}</span> ${safeName}
                        </div>
                        <div style="display:flex; gap:4px; align-items:center;">
                            ${recHospBadge}
                            <button type="button" class="btn-external-nav"
                                    title="Abrir no Google Maps/GPS"
                                    data-cobom-action="open-external"
                                    data-url="${escapeHtml(hospGmapUrl)}">${svgIcon('compass', 11)} GPS</button>
                        </div>
                    </div>
                    <div class="dispatch-unit-details">
                        <span>${safeSubtitle}</span>
                        <div id="eta-container-hosp-${i}">${initialBadge}</div>
                    </div>
                </div>`;
        });
    }
    html += `</div></div>`;

    distanceContainer.innerHTML = html;

    if (roadOk) {
        markFastestRoute(topUnits, 'dispatch-unit-card', 'eta-container-unit', 'Mais rápida');
        markFastestRoute(topHospitals, 'dispatch-hosp-card', 'eta-container-hosp', 'Mais rápido');
    } else if (topUnits.length > 0 || topHospitals.length > 0) {
        // Fallback (sem rede ou matriz indisponível): rotas só para as 3 primeiras
        fetchTopRoutesAsync(originLat, originLng, topUnits.slice(0, 3), topHospitals, reqId);
    }
}

// Badge de tempo/distância por rota (usado na lista já ordenada pela rota)
function etaReadyBadge(route) {
    const durMin = Math.max(1, Math.round(route.duration / 60));
    const distKm = (route.distance / 1000).toFixed(1);
    return `<span class="eta-badge-ready">${svgIcon('route', 11)} ~${durMin} min (${distKm} km)</span>`;
}

// Destaca o item de menor tempo entre os exibidos
function markFastestRoute(list, cardPrefix, containerPrefix, label) {
    let best = -1, bestDur = Infinity;
    list.forEach((c, i) => {
        if (c.route && c.route.duration < bestDur) { bestDur = c.route.duration; best = i; }
    });
    if (best < 0) return;
    const card = document.getElementById(`${cardPrefix}-${best}`);
    const box = document.getElementById(`${containerPrefix}-${best}`);
    if (card) card.classList.add('card-best-eta');
    if (box) {
        const r = list[best].route;
        const durMin = Math.max(1, Math.round(r.duration / 60));
        const distKm = (r.distance / 1000).toFixed(1);
        box.innerHTML = `<span class="eta-badge-best">${svgIcon('star', 11)} ${label}: ~${durMin} min (${distKm} km)</span>`;
    }
}

// Ranking pela rota: matriz de tempo/distância do OSRM (1 chamada por lado).
// Sem rede ou erro, devolve a ordem por linha reta com roadOk = false.
async function rankByRoadDistance(originLat, originLng, units, hospitals) {
    const straight = { units, hospitals, roadOk: false };
    if (!navigator.onLine || (units.length === 0 && hospitals.length === 0)) return straight;

    const profile = (typeof getNetworkProfile === 'function') ? getNetworkProfile() : {};
    const timeoutMs = profile.osrmTimeout || 4500;

    try {
        const [u, h] = await Promise.all([
            routeMatrix(units, originLat, originLng, true, timeoutMs),      // Unidade → origem
            routeMatrix(hospitals, originLat, originLng, false, timeoutMs)  // origem → Hospital
        ]);
        const hasAny = u.some(c => c.route) || h.some(c => c.route);
        if (!hasAny) return straight;

        // Candidatos que a matriz não devolveu: pede a rota uma a uma (com cache),
        // para que a ordenação pela rota valha para as unidades exibidas.
        const fillMissing = async (list, toOrigin) => {
            const missing = list.filter(c => !c.route).slice(0, 6);
            await Promise.all(missing.map(async c => {
                const [lng, lat] = c.destination;
                try {
                    const r = toOrigin
                        ? await getRouteDistance(lat, lng, originLat, originLng)
                        : await getRouteDistance(originLat, originLng, lat, lng);
                    if (r && r.duration != null) c.route = r;
                } catch (_) { /* segue sem rota */ }
            }));
            return list;
        };
        await Promise.all([fillMissing(u, true), fillMissing(h, false)]);

        // Com rota: por distância da rota. Sem rota: ao final, por linha reta.
        const sortByRoad = list => [
            ...list.filter(c => c.route).sort((a, b) => a.route.distance - b.route.distance),
            ...list.filter(c => !c.route)
        ];
        return { units: sortByRoad(u), hospitals: sortByRoad(h), roadOk: true };
    } catch (_) {
        return straight;
    }
}

async function routeMatrix(list, originLat, originLng, toOrigin, timeoutMs) {
    if (!list.length) return [];
    const pts = list.map(c => c.destination);   // [lng, lat]
    const origin = [originLng, originLat];
    const coords = toOrigin ? [...pts, origin] : [origin, ...pts];
    const sources = toOrigin ? pts.map((_, i) => i) : [0];
    const destinations = toOrigin ? [pts.length] : pts.map((_, i) => i + 1);
    const coordStr = coords.map(c => `${c[0]},${c[1]}`).join(';');
    const url = `https://router.project-osrm.org/table/v1/driving/${coordStr}` +
                `?sources=${sources.join(';')}&destinations=${destinations.join(';')}&annotations=distance,duration`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let data;
    try {
        const resp = await fetch(url, { signal: ctrl.signal });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        data = await resp.json();
    } finally {
        clearTimeout(timer);
    }
    if (!data || data.code !== 'Ok') throw new Error((data && data.code) || 'OSRM');

    return list.map((c, k) => {
        const d = toOrigin ? data.distances[k][0] : data.distances[0][k];
        const t = toOrigin ? data.durations[k][0] : data.durations[0][k];
        const route = (d != null && t != null) ? { distance: d, duration: t, source: 'table' } : null;
        return { ...c, route };
    });
}

/**
 * Calcula ETA por via para as Top 3 Unidades BM e Top 3 Hospitais.
 *
 * IMPORTANTE — direção correta das rotas:
 *   • Unidade BM: viatura parte da UNIDADE → vai ao LOCAL PESQUISADO.
 *   • Hospital/UPA: paciente/vítima parte do LOCAL PESQUISADO → vai ao HOSPITAL.
 */
async function fetchTopRoutesAsync(originLat, originLng, topUnits, topHospitals, reqId) {

     // Ajuste dinâmico: em redes lentas, calcula apenas as N melhores
    const profile = (typeof getNetworkProfile === 'function')
        ? getNetworkProfile()
        : { fetchTopRoutes: 3 };
    const limit = Math.max(1, Math.min(profile.fetchTopRoutes || 3, topUnits.length || 1));

    const trimmedUnits = topUnits.slice(0, limit);
    const trimmedHospitals = topHospitals.slice(0, Math.min(limit, topHospitals.length || 0));

    const allCandidates = [
        ...topUnits.map((cand, index) => ({ type: 'unit', index, cand })),
        ...topHospitals.map((cand, index) => ({ type: 'hosp', index, cand }))
    ];

    const routePromises = allCandidates.map(({ type, index, cand }) => {
        // Determina ponto de partida e chegada conforme o tipo:
        //  - Unidade BM:  Unidade → origem pesquisada  (reverseRoute = true)
        //  - Hospital:    origem pesquisada → Hospital (reverseRoute = false)
        let fromLat, fromLng, toLat, toLng;
        if (type === 'unit') {
            fromLat = cand.destination[1];  // lat da Unidade
            fromLng = cand.destination[0];  // lng da Unidade
            toLat   = originLat;            // lat do endereço pesquisado
            toLng   = originLng;            // lng do endereço pesquisado
        } else {
            fromLat = originLat;            // endereço pesquisado
            fromLng = originLng;
            toLat   = cand.destination[1];  // Hospital
            toLng   = cand.destination[0];
        }

        return getRouteDistance(fromLat, fromLng, toLat, toLng)
            .then(route => ({ type, index, cand, route }))
            .catch(err => ({ type, index, cand, error: err }));
    });

    const settled = await Promise.allSettled(routePromises);
    if (reqId !== currentRouteRequestId) return;

    let bestUnitIndex = -1, minUnitDuration = Infinity;
    let bestHospIndex = -1, minHospDuration = Infinity;

    settled.forEach(result => {
        if (result.status !== 'fulfilled' || !result.value) return;
        const { type, index, cand, route } = result.value;
        const containerId = type === 'unit' ? `eta-container-unit-${index}` : `eta-container-hosp-${index}`;
        const container = document.getElementById(containerId);
        if (!container) return;

        if (route && route.duration != null) {
            cand.route = route;
            const durMin = Math.round(route.duration / 60);
            const distKm = (route.distance / 1000).toFixed(1);
            container.innerHTML = `<span class="eta-badge-ready">${svgIcon('route', 11)} ~${durMin} min (${distKm} km)</span>`;

            if (type === 'unit' && route.duration < minUnitDuration) {
                minUnitDuration = route.duration;
                bestUnitIndex = index;
            }
            if (type === 'hosp' && route.duration < minHospDuration) {
                minHospDuration = route.duration;
                bestHospIndex = index;
            }
        } else {
            const km = cand.distanceKm.toFixed(2);
            container.innerHTML = `<span class="eta-badge-straight">${svgIcon('arrow-right', 11)} ${km} km (reta)</span>`;
        }
    });

    if (bestUnitIndex >= 0) {
        const bestCard = document.getElementById(`dispatch-unit-card-${bestUnitIndex}`);
        const bestContainer = document.getElementById(`eta-container-unit-${bestUnitIndex}`);
        if (bestCard) bestCard.classList.add('card-best-eta');
        if (bestContainer && topUnits[bestUnitIndex].route) {
            const r = topUnits[bestUnitIndex].route;
            const durMin = Math.round(r.duration / 60);
            const distKm = (r.distance / 1000).toFixed(1);
            bestContainer.innerHTML = `<span class="eta-badge-best">${svgIcon('star', 11)} Mais rápida: ~${durMin} min (${distKm} km)</span>`;
        }
    }

    if (bestHospIndex >= 0) {
        const bestCard = document.getElementById(`dispatch-hosp-card-${bestHospIndex}`);
        const bestContainer = document.getElementById(`eta-container-hosp-${bestHospIndex}`);
        if (bestCard) bestCard.classList.add('card-best-eta');
        if (bestContainer && topHospitals[bestHospIndex].route) {
            const r = topHospitals[bestHospIndex].route;
            const durMin = Math.round(r.duration / 60);
            const distKm = (r.distance / 1000).toFixed(1);
            bestContainer.innerHTML = `<span class="eta-badge-best">${svgIcon('star', 11)} Mais rápido: ~${durMin} min (${distKm} km)</span>`;
        }
    }
}

// Com cache IndexedDB – busca local antes de consultar OSRM; linha reta como fallback.
// Timeout e comportamento ajustados conforme perfil de rede.
async function getRouteDistance(originLat, originLng, destLat, destLng) {
    const routeKey = `${Number(originLat).toFixed(4)},${Number(originLng).toFixed(4)}_${Number(destLat).toFixed(4)},${Number(destLng).toFixed(4)}`;

    if (window.DB && typeof window.DB.getCachedRoute === 'function') {
        try {
            const cached = await DB.getCachedRoute(routeKey);
            if (cached && typeof cached.distance === 'number') {
                return {
                    distance: cached.distance,
                    duration: cached.duration,
                    source: 'cache'
                };
            }
        } catch (_) {}
    }

    if (navigator.onLine) {
        const profile = (typeof getNetworkProfile === 'function')
            ? getNetworkProfile()
            : { osrmTimeout: 4000 };

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), profile.osrmTimeout);
        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=false`;
            const response = await fetch(url, { signal: controller.signal });
            clearTimeout(timeoutId);
            const data = await response.json();
            if (data.code === 'Ok' && data.routes?.length > 0) {
                const distance = data.routes[0].distance;
                const duration = data.routes[0].duration;

                if (window.DB && typeof window.DB.saveCachedRoute === 'function') {
                    DB.saveCachedRoute(routeKey, distance, duration).catch(() => {});
                }

                return {
                    distance,
                    duration,
                    source: 'online'
                };
            }
        } catch (e) {
            clearTimeout(timeoutId);
        }
    }
    const from = turf.point([originLng, originLat]);
    const to = turf.point([destLng, destLat]);
    const straight = turf.distance(from, to, { units: 'kilometers' }) * 1000;
    return { distance: straight, duration: null, source: 'straight' };
}

// ============================================================
// Rota Offline Aproximada (Janela Dinâmica)
// ============================================================

async function reverseGeocodeCity(lat, lng) {
    if (!navigator.onLine) return null;
    const profile = (typeof getNetworkProfile === 'function')
        ? getNetworkProfile()
        : { reverseGeocodeTimeout: 3500 };

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), profile.reverseGeocodeTimeout);
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=10&addressdetails=1&accept-language=pt`;
        const res = await fetch(url, {
            headers: { 'Accept': 'application/json' },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!res.ok) return null;
        const data = await res.json();
        const addr = data.address || {};
        const city = addr.city || addr.town || addr.municipality || addr.county || null;
        return city ? String(city).trim() : null;
    } catch (e) {
        console.warn('reverseGeocodeCity falhou:', e);
        return null;
    }
}

async function ensureStreetsAroundPoints(originLat, originLng, destLat, destLng) {
    if (typeof loadRMBHCoreStreets === 'function') {
        try { await loadRMBHCoreStreets(); } catch (_) {}
    }

    if (!navigator.onLine) return;

    const municipalities = new Set();

    const [cityOrigin, cityDest] = await Promise.all([
        reverseGeocodeCity(originLat, originLng),
        reverseGeocodeCity(destLat, destLng)
    ]);

    if (cityOrigin) municipalities.add(cityOrigin);
    if (cityDest) municipalities.add(cityDest);

    try {
        const containing = await checkPolygonContainment(originLat, originLng);
        containing.forEach(p => {
            if (p.featureName && p.featureName.length > 3) {
                municipalities.add(p.featureName);
            }
        });
    } catch (_) {}

    for (const mun of municipalities) {
        if (typeof ensureStreetDataForMunicipality === 'function') {
            try {
                await ensureStreetDataForMunicipality(mun);
            } catch (e) {
                console.warn(`Falha ao pré-carregar logradouros de ${mun}:`, e);
            }
        }
    }

    if (typeof invalidateStreetIndex === 'function') {
        invalidateStreetIndex();
    }
}

async function collectStreetSegmentsInBbox(bbox) {
    const layers = await DB.getLayers();
    const segments = [];
    const [minLng, minLat, maxLng, maxLat] = bbox;

    for (const layer of layers) {
        if (!layer?.geojson?.features) continue;
        if (!layer.name || !(layer.name.includes('Logradouros') || layer.name.includes('Ruas'))) continue;

        for (const feature of layer.geojson.features) {
            const geom = feature.geometry;
            if (!geom || (geom.type !== 'LineString' && geom.type !== 'MultiLineString')) continue;

            let fMinLng = Infinity, fMinLat = Infinity, fMaxLng = -Infinity, fMaxLat = -Infinity;
            const processCoords = (c) => {
                const lng = c[0], lat = c[1];
                if (lng < fMinLng) fMinLng = lng;
                if (lat < fMinLat) fMinLat = lat;
                if (lng > fMaxLng) fMaxLng = lng;
                if (lat > fMaxLat) fMaxLat = lat;
            };

            if (geom.type === 'LineString') {
                geom.coordinates.forEach(processCoords);
            } else {
                geom.coordinates.forEach(line => line.forEach(processCoords));
            }

            if (fMaxLng < minLng || fMinLng > maxLng || fMaxLat < minLat || fMinLat > maxLat) continue;

            const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.coordinates;
            for (const line of lines) {
                if (line.length < 2) continue;
                let len = 0;
                for (let i = 1; i < line.length; i++) {
                    len += turf.distance(
                        turf.point(line[i - 1]),
                        turf.point(line[i]),
                        { units: 'meters' }
                    );
                }
                segments.push({ coords: line, length: len });
            }
        }
    }
    return segments;
}

function buildStreetGraph(segments, maxEdges = 1500) {
    const nodes = new Map();
    let edgeCount = 0;

    const getKey = (lng, lat) => `${lng.toFixed(5)},${lat.toFixed(5)}`;

    const addNode = (lng, lat) => {
        const key = getKey(lng, lat);
        if (!nodes.has(key)) {
            nodes.set(key, { lng, lat, edges: [] });
        }
        return key;
    };

    for (const seg of segments) {
        if (edgeCount >= maxEdges) break;
        const coords = seg.coords;
        for (let i = 1; i < coords.length; i++) {
            if (edgeCount >= maxEdges) break;
            const [lng1, lat1] = coords[i - 1];
            const [lng2, lat2] = coords[i];
            const k1 = addNode(lng1, lat1);
            const k2 = addNode(lng2, lat2);
            const w = turf.distance(turf.point([lng1, lat1]), turf.point([lng2, lat2]), { units: 'meters' });
            if (w < 0.5) continue;
            nodes.get(k1).edges.push({ to: k2, weight: w });
            nodes.get(k2).edges.push({ to: k1, weight: w });
            edgeCount += 2;
        }
    }

    const nodeKeys = Array.from(nodes.keys());
    for (let i = 0; i < nodeKeys.length && edgeCount < maxEdges; i++) {
        const n1 = nodes.get(nodeKeys[i]);
        for (let j = i + 1; j < nodeKeys.length && edgeCount < maxEdges; j++) {
            const n2 = nodes.get(nodeKeys[j]);
            const d = turf.distance(
                turf.point([n1.lng, n1.lat]),
                turf.point([n2.lng, n2.lat]),
                { units: 'meters' }
            );
            if (d > 0.8 && d < 18) {
                n1.edges.push({ to: nodeKeys[j], weight: d });
                n2.edges.push({ to: nodeKeys[i], weight: d });
                edgeCount += 2;
            }
        }
    }

    return { nodes, edgeCount };
}

function dijkstra(graph, startKey, endKey) {
    const { nodes } = graph;
    if (!nodes.has(startKey) || !nodes.has(endKey)) return null;

    const dist = new Map();
    const prev = new Map();
    const pq = [];

    for (const key of nodes.keys()) {
        dist.set(key, Infinity);
    }
    dist.set(startKey, 0);
    pq.push([0, startKey]);

    while (pq.length > 0) {
        pq.sort((a, b) => a[0] - b[0]);
        const [d, u] = pq.shift();
        if (d > dist.get(u)) continue;
        if (u === endKey) break;

        for (const { to, weight } of nodes.get(u).edges) {
            const nd = d + weight;
            if (nd < dist.get(to)) {
                dist.set(to, nd);
                prev.set(to, u);
                pq.push([nd, to]);
            }
        }
    }

    if (!prev.has(endKey) && startKey !== endKey) return null;

    const path = [];
    let cur = endKey;
    while (cur) {
        const n = nodes.get(cur);
        path.push([n.lng, n.lat]);
        cur = prev.get(cur);
    }
    path.reverse();
    return path.length >= 2 ? path : null;
}

function findNearestNode(graph, lng, lat) {
    let bestKey = null;
    let bestDist = Infinity;
    for (const [key, node] of graph.nodes) {
        const d = turf.distance(
            turf.point([lng, lat]),
            turf.point([node.lng, node.lat]),
            { units: 'meters' }
        );
        if (d < bestDist) {
            bestDist = d;
            bestKey = key;
        }
    }
    return { key: bestKey, dist: bestDist };
}

async function findApproxOfflineRoute(originLat, originLng, destLat, destLng) {
    const startTime = performance.now();
    const TIMEOUT = 2800;
    const profile = (typeof getNetworkProfile === 'function')
    ? getNetworkProfile()
    : { offlineRouteMaxEdges: 1500 };
const MAX_EDGES = profile.offlineRouteMaxEdges || 1500;

    try {
        await ensureStreetsAroundPoints(originLat, originLng, destLat, destLng);
    } catch (e) {
        console.warn('ensureStreetsAroundPoints:', e);
    }

    let bufferKm = 0.5;
    const expansions = [0.7, 0.8, 1.0, 1.2];

    for (let attempt = 0; attempt <= expansions.length; attempt++) {
        if (performance.now() - startTime > TIMEOUT) {
            console.warn('Timeout na rota offline');
            return null;
        }

        const line = turf.lineString([[originLng, originLat], [destLng, destLat]]);
        const buffered = turf.buffer(line, bufferKm, { units: 'kilometers' });
        const bbox = turf.bbox(buffered);

        const segments = await collectStreetSegmentsInBbox(bbox);
        console.log(`Janela ${attempt + 1}: buffer ${bufferKm.toFixed(1)} km → ${segments.length} segmentos`);

        if (segments.length < 2) {
            if (attempt < expansions.length) bufferKm += expansions[attempt];
            continue;
        }

        const graph = buildStreetGraph(segments, MAX_EDGES);
        if (graph.nodes.size < 2) {
            if (attempt < expansions.length) bufferKm += expansions[attempt];
            continue;
        }

        const startSnap = findNearestNode(graph, originLng, originLat);
        const endSnap = findNearestNode(graph, destLng, destLat);

        if (!startSnap.key || !endSnap.key || startSnap.dist > 180 || endSnap.dist > 180) {
            if (attempt < expansions.length) bufferKm += expansions[attempt];
            continue;
        }

        const path = dijkstra(graph, startSnap.key, endSnap.key);
        if (path && path.length >= 2) {
            let dist = 0;
            for (let i = 1; i < path.length; i++) {
                dist += turf.distance(turf.point(path[i - 1]), turf.point(path[i]), { units: 'meters' });
            }
            return {
                path,
                distanceMeters: Math.round(dist),
                attempts: attempt + 1,
                snapOrigin: startSnap.dist,
                snapDest: endSnap.dist
            };
        }

        if (attempt < expansions.length) bufferKm += expansions[attempt];
    }

    return null;
}

function drawOfflineRoute(originPos, path, name, distanceMeters) {
    if (window.distanceLine) { map.removeLayer(window.distanceLine); window.distanceLine = null; }
    if (window.distanceMarker) { map.removeLayer(window.distanceMarker); window.distanceMarker = null; }
    if (window.routingControl) { map.removeControl(window.routingControl); window.routingControl = null; }

    const latlngs = path.map(c => [c[1], c[0]]);
    latlngs.unshift([originPos.lat, originPos.lng]);
    latlngs.push([path[path.length - 1][1], path[path.length - 1][0]]);

    window.distanceLine = L.polyline(latlngs, {
        color: '#1a5276',
        weight: 5,
        opacity: 0.9,
        lineJoin: 'round'
    }).addTo(map);

    const distKm = (distanceMeters / 1000).toFixed(2);

    window.distanceMarker = L.marker([latlngs[latlngs.length - 1][0], latlngs[latlngs.length - 1][1]], {
        icon: window.destIcon
    }).addTo(map)
        .bindPopup(`
    <div class="route-popup">
        <span class="route-popup-title route-popup-title-info">${name}</span>
        <div class="route-popup-body">
            <b>Rota offline aproximada (vias locais)</b><br>
            Distância: <b>${distKm} km</b>
            <small class="route-popup-muted">
                Calculada com a malha de logradouros disponível no dispositivo.<br>
                Pode conter pequenas imprecisões.
            </small>
        </div>
    </div>
`).openPopup();

    map.fitBounds(L.latLngBounds(latlngs), { padding: [50, 50] });
    showToast(`Rota offline aproximada: ${distKm} km`, 'success', 4000);
}

/**
 * Desenha linha reta entre origem e destino.
 * O parâmetro reverseRoute apenas altera o rótulo (o traçado geométrico é idêntico).
 */
function drawStraightLine(originPos, lat, lng, name, distance, reverseRoute = false) {
    if (window.distanceLine) { map.removeLayer(window.distanceLine); window.distanceLine = null; }
    if (window.distanceMarker) { map.removeLayer(window.distanceMarker); window.distanceMarker = null; }
    if (window.routingControl) { map.removeControl(window.routingControl); window.routingControl = null; }

    const latlngs = [[originPos.lat, originPos.lng], [lat, lng]];
    window.distanceLine = L.polyline(latlngs, {
        color: '#e74c3c',
        weight: 3,
        dashArray: '8,6',
        opacity: 0.9
    }).addTo(map);

    const distText = distance.toFixed(2);

    const routeLabel = reverseRoute
        ? `Viatura de <b>${name}</b> → local pesquisado`
        : `Local pesquisado → <b>${name}</b>`;

    const popupContent = `
    <div class="route-popup">
        <span class="route-popup-title">${routeLabel}</span>
        <div class="route-popup-body">
            <b>Rota offline (linha reta)</b><br>
            Distância aproximada: <b>${distText} km</b>
            <small class="route-popup-muted">
                Sem grafo de vias disponível no momento.
            </small>
        </div>
         <button id="btnCalcOfflineRoute" class="route-popup-btn">
            ${svgIcon('route', 12)} Calcular rota aproximada pelas vias locais
        </button>
    </div>
`;

    window.distanceMarker = L.marker([lat, lng], {
        icon: window.destIcon
    }).addTo(map)
        .bindPopup(popupContent).openPopup();

    map.fitBounds(L.latLngBounds(latlngs), { padding: [50, 50] });

    setTimeout(() => {
        const btn = document.getElementById('btnCalcOfflineRoute');
        if (btn) {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                btn.innerHTML = `${svgIcon('clock', 12)} Calculando...`;
                showToast('Calculando rota offline pelas vias locais...', 'info', 2500);

                try {
                    const result = await findApproxOfflineRoute(
                        originPos.lat, originPos.lng,
                        lat, lng
                    );

                    if (result && result.path) {
                        drawOfflineRoute(originPos, result.path, name, result.distanceMeters);
                    } else {
                        showToast(
                            'Não foi possível traçar rota pelas vias locais. Verifique se a malha do município está carregada ou tente novamente online.',
                            'warning',
                            5500
                        );
                        btn.disabled = false;
                        btn.innerHTML = `${svgIcon('route', 12)} Calcular rota aproximada pelas vias locais`;
                    }
                } catch (err) {
                    console.error('Erro na rota offline:', err);
                    showToast('Erro ao calcular rota offline.', 'error');
                    btn.disabled = false;
                    btn.innerHTML = `${svgIcon('route', 12)} Calcular rota aproximada pelas vias locais`;
                }
            });
        }
    }, 300);

    showToast(`Rota offline: linha reta aproximada (${distText} km).`, 'warning', 4500);
}

/**
 * Desenha a rota entre origem e a feição.
 * @param {number}  lng
 * @param {number}  lat
 * @param {string}  name
 * @param {number}  distance   distância em linha reta (km)
 * @param {boolean} reverseRoute  true → rota feição → origem (Unidades BM);
 *                                false → rota origem → feição (Hospitais)
 */
async function focusOnFeature(lng, lat, name, distance, reverseRoute = false) {
    if (!originMarker) return;

    // 👇 Esconde feições (polígonos) durante a rota; restaura ao sair do modo rota.
    if (typeof window.enterRouteViewMode === 'function') {
        await window.enterRouteViewMode();
    }

    const originPos = originMarker.getLatLng();

    if (window.distanceLine) { map.removeLayer(window.distanceLine); window.distanceLine = null; }
    if (window.distanceMarker) { map.removeLayer(window.distanceMarker); window.distanceMarker = null; }
    if (window.routingControl) { map.removeControl(window.routingControl); window.routingControl = null; }

    const fromLat = reverseRoute ? lat : originPos.lat;
    const fromLng = reverseRoute ? lng : originPos.lng;
    const toLat   = reverseRoute ? originPos.lat : lat;
    const toLng   = reverseRoute ? originPos.lng : lng;

    const routeLabel = reverseRoute
        ? `Viatura de <b>${name}</b> → local pesquisado`
        : `Local pesquisado → <b>${name}</b>`;

    if (navigator.onLine) {
        const tempMarker = L.marker([lat, lng], {
            icon: window.destIcon
        }).addTo(map)
            .bindPopup(`<b>${name}</b><br>🚗 Carregando traçado da rota...`).openPopup();

        try {
            const route = await getRouteDistance(fromLat, fromLng, toLat, toLng);
            if (route && route.source !== 'straight') {
                window.routingControl = L.Routing.control({
                    waypoints: [L.latLng(fromLat, fromLng), L.latLng(toLat, toLng)],
                    routeWhileDragging: false,
                    showAlternatives: false,
                    addWaypoints: false,
                    fitSelectedRoutes: true,
                    lineOptions: { styles: [{ color: '#e74c3c', weight: 5, opacity: 0.85 }] }
                }).addTo(map);

                window.routingControl.on('routesfound', e => {
                    const r = e.routes[0];
                    const dist = (r.summary.totalDistance / 1000).toFixed(2);
                    const dur = Math.round(r.summary.totalTime / 60);
                    map.removeLayer(tempMarker);

                    window.distanceMarker = L.marker([lat, lng], {
                        icon: window.destIcon
                    }).addTo(map)
                        .bindPopup(`
    <div class="route-popup">
        <span class="route-popup-title">${routeLabel}</span>
        <div class="route-popup-body">
            <b>Tempo estimado:</b> ~${dur} min<br>
            <b>Distância por via:</b> ${dist} km
        </div>
    </div>`).openPopup();
                });

                window.routingControl.on('routingerror', () => {
                    map.removeLayer(tempMarker);
                    drawStraightLine(originPos, lat, lng, name, distance, reverseRoute);
                });
                return;
            } else {
                map.removeLayer(tempMarker);
                drawStraightLine(originPos, lat, lng, name, distance, reverseRoute);
            }
        } catch (e) {
            if (tempMarker) map.removeLayer(tempMarker);
            drawStraightLine(originPos, lat, lng, name, distance, reverseRoute);
        }
    } else {
        drawStraightLine(originPos, lat, lng, name, distance, reverseRoute);
    }
}

// ===========================================================================
// POIs PRÓXIMOS (reutilizável)
// ---------------------------------------------------------------------------
// Encontra os N POIs mais próximos de um ponto, agrupados por tipo.
// Otimizado para chamadas repetidas (uma vez por parada de rota):
//   • Pré-filtro por bbox em graus (descarta antes de chamar turf.distance)
//   • Skip imediato de features OTHER/MUNICIPIO (evita classificação pesada)
//   • Cache de camadas por 30 s (evita DB.getLayers repetido em popups)
//   • Aceita `layers` pré-carregado para batch (ex.: análise de rota inteira)
// ===========================================================================
let _findPoiLayersCache = null;
let _findPoiLayersCacheTime = 0;
const FIND_POI_LAYERS_TTL = 30000;

async function findNearbyPOIs(lat, lng, opts = {}) {
    const {
        maxDistanceKm = 5,
        topUnits      = 3,
        topHospitals  = 2,
        topHydrants   = 3,
        topEvents     = 2,
        layers        = null
    } = opts;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return { units: [], hospitals: [], hydrants: [], events: [] };
    }

    // ---- Cache curto de camadas (evita 5-10 DB reads em popups rápidos) ----
    let allLayers = layers;
    if (!allLayers) {
        const now = Date.now();
        if (_findPoiLayersCache && (now - _findPoiLayersCacheTime) < FIND_POI_LAYERS_TTL) {
            allLayers = _findPoiLayersCache;
        } else {
            allLayers = await DB.getLayers();
            _findPoiLayersCache = allLayers;
            _findPoiLayersCacheTime = now;
        }
    }

    const originPoint = turf.point([lng, lat]);
    const buckets = { units: [], hospitals: [], hydrants: [], events: [] };

    // Pré-filtro de bbox (1° lat ≈ 111 km)
    const maxDegLat = maxDistanceKm / 111;
    const cosLat = Math.cos(lat * Math.PI / 180) || 0.001;
    const maxDegLng = maxDistanceKm / (111 * cosLat);

    for (const layer of allLayers) {
        if (!layer?.geojson?.features) continue;
        for (const f of layer.geojson.features) {
            const cls = getFeatureClassification(f);
            if (cls === 'OTHER' || cls === 'MUNICIPIO') continue;

            let coord = null;
            if (f.geometry?.type === 'Point') {
                coord = { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
            } else if (cls === 'EVENTO_FOGO' &&
                       (f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon')) {
                try {
                    const c = turf.center(f);
                    coord = { lng: c.geometry.coordinates[0], lat: c.geometry.coordinates[1] };
                } catch (_) { continue; }
            }
            if (!coord) continue;

            if (Math.abs(coord.lat - lat) > maxDegLat) continue;
            if (Math.abs(coord.lng - lng) > maxDegLng) continue;

            const dKm = turf.distance(originPoint, turf.point([coord.lng, coord.lat]), { units: 'kilometers' });
            if (dKm > maxDistanceKm) continue;

            const item = { distanceKm: dKm, coord, properties: f.properties || {}, feature: f };

            if (cls === 'UNIDADE_BM')       buckets.units.push(item);
            else if (cls === 'HOSPITAL')    buckets.hospitals.push(item);
            else if (cls === 'HIDRANTE')    buckets.hydrants.push(item);
            else if (cls === 'EVENTO_FOGO') buckets.events.push(item);
        }
    }

    const sortSlice = (arr, n) => arr.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, n);

    return {
        units:     sortSlice(buckets.units, topUnits),
        hospitals: sortSlice(buckets.hospitals, topHospitals),
        hydrants:  sortSlice(buckets.hydrants, topHydrants),
        events:    sortSlice(buckets.events, topEvents)
    };
}

window.findNearbyPOIs = findNearbyPOIs;

window.setOriginFromFeature = function (lat, lng, name) {
    if (map) {
        setOrigin(lat, lng, name);
        map.setView([lat, lng], 14);
        calculateDistancesToAllFeatures(lat, lng);
        showToast(`Origem definida: ${name}`, 'success');
    }
};

/**
 * Garante que exista uma origem para cálculo de rota.
 * Ordem de preferência:
 *   1) origem já definida no mapa (marker existente)
 *   2) GPS atual do dispositivo
 *   3) aviso ao usuário
 *
 * Retorna { lat, lng } em caso de sucesso, ou null.
 */
async function ensureOriginAvailable() {
    // 1) Já existe
    if (originMarker) {
        const pos = originMarker.getLatLng();
        return { lat: pos.lat, lng: pos.lng };
    }

    // 2) GPS
    if ('geolocation' in navigator) {
        showToast('Sem origem definida. Obtendo sua localização atual...', 'info', 2500);

        const gps = await new Promise(resolve => {
            navigator.geolocation.getCurrentPosition(
                p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
                () => resolve(null),
                { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
            );
        });

        if (gps) {
            setOrigin(gps.lat, gps.lng, 'Localização atual (GPS)');
            calculateDistancesToAllFeatures(gps.lat, gps.lng);
            showToast('Origem definida via GPS.', 'success', 2500);
            return gps;
        }
    }

    // 3) Sem sucesso
    showToast(
        'Defina uma origem: use GPS, pesquise um endereço/coordenada ou clique no mapa.',
        'warning',
        4500
    );
    return null;
}
window.ensureOriginAvailable = ensureOriginAvailable;


/**
 * Rota até a feição.
 *  - Se já há origem no mapa, usa-a.
 *  - Caso contrário, tenta GPS. Só avisa se ambos falharem.
 *  - reverseRoute = true para Unidades BM (viatura sai da Unidade → origem).
 */
window.routeToFeature = async function (lng, lat, name, reverseRoute = false) {
    const origin = await ensureOriginAvailable();
    if (!origin) return;

    const distance = turf.distance(
        turf.point([origin.lng, origin.lat]),
        turf.point([lng, lat]),
        { units: 'kilometers' }
    );
    focusOnFeature(lng, lat, name, distance, reverseRoute);
};

window.copyFeatureCoords = function (lat, lng) {
    const text = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(`Coordenadas copiadas: ${text}`, 'info'))
            .catch(() => showToast(`Coordenadas: ${text}`, 'info'));
    } else {
        showToast(`Coordenadas: ${text}`, 'info');
    }
};

window.zoomToCoords = function (lat, lng, zoomLevel = 15) {
    if (map) map.setView([lat, lng], zoomLevel);
};