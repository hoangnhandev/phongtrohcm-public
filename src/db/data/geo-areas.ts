export interface AreaSeed {
  id: string;
  slug: string;
  name: string;
  kind: 'quan' | 'thanh-pho' | 'huyen';
  centroid_lat: number;
  centroid_lng: number;
}

export const AREAS_SEED: AreaSeed[] = [
  { id: 'area-quan-1', slug: 'quan-1', name: 'Quận 1', kind: 'quan', centroid_lat: 10.7756, centroid_lng: 106.7019 },
  { id: 'area-quan-3', slug: 'quan-3', name: 'Quận 3', kind: 'quan', centroid_lat: 10.7844, centroid_lng: 106.6844 },
  { id: 'area-quan-4', slug: 'quan-4', name: 'Quận 4', kind: 'quan', centroid_lat: 10.7578, centroid_lng: 106.7052 },
  { id: 'area-quan-5', slug: 'quan-5', name: 'Quận 5', kind: 'quan', centroid_lat: 10.754, centroid_lng: 106.6634 },
  { id: 'area-quan-6', slug: 'quan-6', name: 'Quận 6', kind: 'quan', centroid_lat: 10.7481, centroid_lng: 106.6352 },
  { id: 'area-quan-7', slug: 'quan-7', name: 'Quận 7', kind: 'quan', centroid_lat: 10.734, centroid_lng: 106.7218 },
  { id: 'area-quan-8', slug: 'quan-8', name: 'Quận 8', kind: 'quan', centroid_lat: 10.7241, centroid_lng: 106.6286 },
  { id: 'area-quan-10', slug: 'quan-10', name: 'Quận 10', kind: 'quan', centroid_lat: 10.7746, centroid_lng: 106.6679 },
  { id: 'area-quan-11', slug: 'quan-11', name: 'Quận 11', kind: 'quan', centroid_lat: 10.7629, centroid_lng: 106.6501 },
  { id: 'area-quan-12', slug: 'quan-12', name: 'Quận 12', kind: 'quan', centroid_lat: 10.8672, centroid_lng: 106.6413 },
  { id: 'area-binh-thanh', slug: 'binh-thanh', name: 'Bình Thạnh', kind: 'quan', centroid_lat: 10.8106, centroid_lng: 106.7091 },
  { id: 'area-phu-nhuan', slug: 'phu-nhuan', name: 'Phú Nhuận', kind: 'quan', centroid_lat: 10.7992, centroid_lng: 106.6803 },
  { id: 'area-go-vap', slug: 'go-vap', name: 'Gò Vấp', kind: 'quan', centroid_lat: 10.8387, centroid_lng: 106.6653 },
  { id: 'area-tan-binh', slug: 'tan-binh', name: 'Tân Bình', kind: 'quan', centroid_lat: 10.8015, centroid_lng: 106.6526 },
  { id: 'area-tan-phu', slug: 'tan-phu', name: 'Tân Phú', kind: 'quan', centroid_lat: 10.7901, centroid_lng: 106.6281 },
  { id: 'area-binh-tan', slug: 'binh-tan', name: 'Bình Tân', kind: 'quan', centroid_lat: 10.7652, centroid_lng: 106.6038 },
  { id: 'area-thu-duc', slug: 'thu-duc', name: 'TP. Thủ Đức', kind: 'thanh-pho', centroid_lat: 10.8494, centroid_lng: 106.7537 },
  { id: 'area-binh-chanh', slug: 'binh-chanh', name: 'Bình Chánh', kind: 'huyen', centroid_lat: 10.6874, centroid_lng: 106.5939 },
  { id: 'area-hoc-mon', slug: 'hoc-mon', name: 'Hóc Môn', kind: 'huyen', centroid_lat: 10.8863, centroid_lng: 106.5924 },
  { id: 'area-cu-chi', slug: 'cu-chi', name: 'Củ Chi', kind: 'huyen', centroid_lat: 11.0067, centroid_lng: 106.5132 },
  { id: 'area-nha-be', slug: 'nha-be', name: 'Nhà Bè', kind: 'huyen', centroid_lat: 10.6953, centroid_lng: 106.7049 },
  { id: 'area-can-gio', slug: 'can-gio', name: 'Cần Giờ', kind: 'huyen', centroid_lat: 10.4114, centroid_lng: 106.9547 },
];
