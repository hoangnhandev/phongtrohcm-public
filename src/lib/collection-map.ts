import L from 'leaflet';

function ensureLeafletCss(): void {
  if (document.querySelector('link[data-leaflet-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/vendor/leaflet.css';
  link.dataset.leafletCss = '1';
  document.head.appendChild(link);
}

export interface MapListingPin {
  id: string;
  slug: string;
  title: string;
  price_month: number;
  price_short: string;
  price_full: string;
  public_lat: number;
  public_lng: number;
  is_managed: boolean;
  is_verified: boolean;
  cover_url: string | null;
  summary_line: string;
  href: string;
}

export interface MapSchoolPin {
  slug: string;
  short_name: string;
  lat: number;
  lng: number;
}

export interface MountMapOptions {
  container: HTMLElement;
  listings: MapListingPin[];
  schools: MapSchoolPin[];
  selectedId?: string | null;
  center?: [number, number];
  zoom?: number;
  onSelectListing?: (item: MapListingPin) => void;
  onMoveEnd?: () => void;
}

export interface MountedMapHandle {
  destroy(): void;
  zoomIn(): void;
  zoomOut(): void;
  setSelected(id: string): void;
  locateUser(onStatus: (msg: string) => void): void;
  updateListings(listings: MapListingPin[], selectedId?: string | null): void;
  invalidateSize(): void;
}

const SHIELD_SVG =
  '<svg class="ic ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>';

const SCHOOL_SVG =
  '<svg class="ic ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></svg>';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPinIcon(item: MapListingPin, isSelected: boolean): L.DivIcon {
  const cls = isSelected ? 'mpin sel' : item.is_verified ? 'mpin v' : 'mpin';
  const shield = !isSelected && item.is_verified ? SHIELD_SVG : '';
  const ariaLabel = [item.price_short, item.title].filter(Boolean).join(' — ');
  return L.divIcon({
    className: 'lf-mpin-wrap',
    html: `<button type="button" class="${cls}" aria-label="${escapeHtml(ariaLabel)}">${shield}<span>${escapeHtml(item.price_short)}</span></button>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function buildSchoolIcon(school: MapSchoolPin): L.DivIcon {
  return L.divIcon({
    className: 'lf-mschool-wrap',
    html: `<div class="mschool"><i>${SCHOOL_SVG}</i><span>${escapeHtml(school.short_name)}</span></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function mountCollectionMap(options: MountMapOptions): MountedMapHandle {
  ensureLeafletCss();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaultCenter: [number, number] = options.center ?? [10.8038, 106.7147];

  const map = L.map(options.container, {
    center: defaultCenter,
    zoom: options.zoom ?? 14,
    zoomControl: false,
    attributionControl: true,
    zoomAnimation: !reducedMotion,
    fadeAnimation: !reducedMotion,
    markerZoomAnimation: !reducedMotion,
  });

  map.attributionControl.setPrefix(false);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const schoolLayer = L.layerGroup().addTo(map);
  let userMarker: L.CircleMarker | null = null;

  let currentListings = options.listings;
  let currentSelectedId = options.selectedId ?? options.listings[0]?.id ?? null;

  const renderSchools = () => {
    schoolLayer.clearLayers();
    for (const s of options.schools) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      L.marker([s.lat, s.lng], {
        icon: buildSchoolIcon(s),
        interactive: false,
        zIndexOffset: 100,
      }).addTo(schoolLayer);
    }
  };

  const renderListings = (fitBounds: boolean) => {
    markerLayer.clearLayers();
    const coords: [number, number][] = [];

    for (const item of currentListings) {
      if (!Number.isFinite(item.public_lat) || !Number.isFinite(item.public_lng)) continue;
      coords.push([item.public_lat, item.public_lng]);
      const isSel = item.id === currentSelectedId;
      const marker = L.marker([item.public_lat, item.public_lng], {
        icon: buildPinIcon(item, isSel),
        keyboard: false,
        zIndexOffset: isSel ? 1000 : item.is_verified ? 500 : 200,
      });
      marker.on('click', () => {
        currentSelectedId = item.id;
        renderListings(false);
        options.onSelectListing?.(item);
      });
      marker.addTo(markerLayer);
    }

    if (fitBounds && coords.length > 0) {
      if (coords.length === 1) {
        map.setView(coords[0]!, 15, { animate: false });
      } else {
        map.fitBounds(L.latLngBounds(coords), {
          padding: [48, 48],
          maxZoom: 15,
          animate: false,
        });
      }
    }
  };

  renderSchools();
  renderListings(true);

  if (options.onMoveEnd) {
    map.on('moveend', () => {
      options.onMoveEnd?.();
    });
  }

  return {
    destroy() {
      map.remove();
      options.container.classList.remove('leaflet-container');
    },
    zoomIn() {
      map.zoomIn(1, { animate: !reducedMotion });
    },
    zoomOut() {
      map.zoomOut(1, { animate: !reducedMotion });
    },
    setSelected(id: string) {
      currentSelectedId = id;
      renderListings(false);
    },
    locateUser(onStatus: (msg: string) => void) {
      if (!('geolocation' in navigator)) {
        onStatus('Trình duyệt không hỗ trợ định vị.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const latlng: [number, number] = [pos.coords.latitude, pos.coords.longitude];
          if (userMarker) {
            userMarker.setLatLng(latlng);
          } else {
            userMarker = L.circleMarker(latlng, {
              radius: 8,
              color: '#fff',
              weight: 3,
              fillColor: '#0E4E5A',
              fillOpacity: 1,
            }).addTo(map);
          }
          map.setView(latlng, 15, { animate: !reducedMotion });
          onStatus('');
        },
        () => {
          onStatus('Không thể truy cập vị trí của bạn.');
        },
        { enableHighAccuracy: false, timeout: 6000 }
      );
    },
    updateListings(listings: MapListingPin[], selectedId?: string | null) {
      currentListings = listings;
      currentSelectedId = selectedId ?? listings[0]?.id ?? null;
      renderListings(false);
    },
    invalidateSize() {
      map.invalidateSize({ animate: false });
    },
  };
}
