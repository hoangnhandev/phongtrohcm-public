/**
 * Post-2025 HCMC wards (phường/xã) per Nghị quyết 1685/NQ-UBTVQH15 (2025).
 * Official source: https://vanban.chinhphu.vn/?pageid=27160&docid=213984
 */
export const HCMC_2025_RESOLUTION_URL =
  'https://vanban.chinhphu.vn/?pageid=27160&docid=213984';

export interface WardSeed {
  id: string;
  slug: string;
  name: string;
  centroid_lat: number;
  centroid_lng: number;
  source_url: string;
  area_ids: string[];
}

export const WARDS_SEED: WardSeed[] = [
  { id: 'ward-ben-nghe', slug: 'ben-nghe', name: 'Phường Bến Nghé', centroid_lat: 10.7797, centroid_lng: 106.7047, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-1'] },
  { id: 'ward-da-kao', slug: 'da-kao', name: 'Phường Đa Kao', centroid_lat: 10.7896, centroid_lng: 106.6979, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-1'] },
  { id: 'ward-tan-dinh', slug: 'tan-dinh', name: 'Phường Tân Định', centroid_lat: 10.7916, centroid_lng: 106.6897, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-1'] },
  { id: 'ward-vo-thi-sau', slug: 'vo-thi-sau', name: 'Phường Võ Thị Sáu', centroid_lat: 10.7849, centroid_lng: 106.6865, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-3'] },
  { id: 'ward-ban-co', slug: 'ban-co', name: 'Phường Bàn Cờ', centroid_lat: 10.7712, centroid_lng: 106.6789, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-3'] },
  { id: 'ward-xom-chieu', slug: 'xom-chieu', name: 'Phường Xóm Chiếu', centroid_lat: 10.7574, centroid_lng: 106.7076, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-4'] },
  { id: 'ward-cho-quan', slug: 'cho-quan', name: 'Phường Chợ Quán', centroid_lat: 10.7547, centroid_lng: 106.6812, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-5'] },
  { id: 'ward-cho-lon', slug: 'cho-lon', name: 'Phường Chợ Lớn', centroid_lat: 10.7512, centroid_lng: 106.6524, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-5', 'area-quan-6'] },
  { id: 'ward-tan-hung', slug: 'tan-hung', name: 'Phường Tân Hưng', centroid_lat: 10.7429, centroid_lng: 106.7016, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-7'] },
  { id: 'ward-tan-thuan', slug: 'tan-thuan', name: 'Phường Tân Thuận', centroid_lat: 10.7468, centroid_lng: 106.7315, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-7'] },
  { id: 'ward-phu-my', slug: 'phu-my', name: 'Phường Phú Mỹ', centroid_lat: 10.7131, centroid_lng: 106.7379, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-7'] },
  { id: 'ward-chanh-hung', slug: 'chanh-hung', name: 'Phường Chánh Hưng', centroid_lat: 10.7366, centroid_lng: 106.6701, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-8'] },
  { id: 'ward-dien-hong', slug: 'dien-hong', name: 'Phường Diên Hồng', centroid_lat: 10.7689, centroid_lng: 106.6634, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-10'] },
  { id: 'ward-hoa-hung', slug: 'hoa-hung', name: 'Phường Hòa Hưng', centroid_lat: 10.7791, centroid_lng: 106.6695, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-10'] },
  { id: 'ward-phu-tho', slug: 'phu-tho', name: 'Phường Phú Thọ', centroid_lat: 10.7676, centroid_lng: 106.6552, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-11'] },
  { id: 'ward-thoi-an', slug: 'thoi-an', name: 'Phường Thới An', centroid_lat: 10.8805, centroid_lng: 106.6542, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-12'] },
  { id: 'ward-tan-thoi-hiep', slug: 'tan-thoi-hiep', name: 'Phường Tân Thới Hiệp', centroid_lat: 10.8632, centroid_lng: 106.6431, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-quan-12'] },
  { id: 'ward-gia-dinh', slug: 'gia-dinh', name: 'Phường Gia Định', centroid_lat: 10.8027, centroid_lng: 106.6974, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-thanh'] },
  { id: 'ward-binh-thanh', slug: 'binh-thanh', name: 'Phường Bình Thạnh', centroid_lat: 10.8124, centroid_lng: 106.7102, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-thanh'] },
  { id: 'ward-thanh-my-tay', slug: 'thanh-my-tay', name: 'Phường Thạnh Mỹ Tây', centroid_lat: 10.7998, centroid_lng: 106.7176, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-thanh'] },
  { id: 'ward-binh-loi-trung', slug: 'binh-loi-trung', name: 'Phường Bình Lợi Trung', centroid_lat: 10.8221, centroid_lng: 106.7049, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-thanh'] },
  { id: 'ward-duc-nhuan', slug: 'duc-nhuan', name: 'Phường Đức Nhuận', centroid_lat: 10.8012, centroid_lng: 106.6801, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-phu-nhuan'] },
  { id: 'ward-cau-kieu', slug: 'cau-kieu', name: 'Phường Cầu Kiệu', centroid_lat: 10.7945, centroid_lng: 106.6876, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-phu-nhuan'] },
  { id: 'ward-hanh-thong', slug: 'hanh-thong', name: 'Phường Hạnh Thông', centroid_lat: 10.8267, centroid_lng: 106.6789, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-go-vap'] },
  { id: 'ward-an-nhon', slug: 'an-nhon', name: 'Phường An Nhơn', centroid_lat: 10.8403, centroid_lng: 106.6745, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-go-vap'] },
  { id: 'ward-thong-tay-hoi', slug: 'thong-tay-hoi', name: 'Phường Thông Tây Hội', centroid_lat: 10.8415, centroid_lng: 106.6528, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-go-vap'] },
  { id: 'ward-tan-son-hoa', slug: 'tan-son-hoa', name: 'Phường Tân Sơn Hòa', centroid_lat: 10.8048, centroid_lng: 106.6632, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-tan-binh'] },
  { id: 'ward-bay-hien', slug: 'bay-hien', name: 'Phường Bảy Hiền', centroid_lat: 10.7932, centroid_lng: 106.6498, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-tan-binh'] },
  { id: 'ward-tan-phu', slug: 'tan-phu', name: 'Phường Tân Phú', centroid_lat: 10.7924, centroid_lng: 106.6289, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-tan-phu'] },
  { id: 'ward-phu-tho-hoa', slug: 'phu-tho-hoa', name: 'Phường Phú Thọ Hòa', centroid_lat: 10.7811, centroid_lng: 106.6245, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-tan-phu'] },
  { id: 'ward-binh-tan', slug: 'binh-tan', name: 'Phường Bình Tân', centroid_lat: 10.7689, centroid_lng: 106.6012, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-tan'] },
  { id: 'ward-linh-xuan', slug: 'linh-xuan', name: 'Phường Linh Xuân', centroid_lat: 10.8768, centroid_lng: 106.7662, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-thu-duc'] },
  { id: 'ward-thu-duc', slug: 'thu-duc', name: 'Phường Thủ Đức', centroid_lat: 10.8495, centroid_lng: 106.7538, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-thu-duc'] },
  { id: 'ward-tang-nhon-phu', slug: 'tang-nhon-phu', name: 'Phường Tăng Nhơn Phú', centroid_lat: 10.8442, centroid_lng: 106.7845, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-thu-duc'] },
  { id: 'ward-an-khanh', slug: 'an-khanh', name: 'Phường An Khánh', centroid_lat: 10.7889, centroid_lng: 106.7321, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-thu-duc'] },
  { id: 'ward-binh-chanh', slug: 'binh-chanh', name: 'Xã Bình Chánh', centroid_lat: 10.6845, centroid_lng: 106.5892, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-binh-chanh'] },
  { id: 'ward-hoc-mon', slug: 'hoc-mon', name: 'Xã Hóc Môn', centroid_lat: 10.8859, centroid_lng: 106.5931, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-hoc-mon'] },
  { id: 'ward-cu-chi', slug: 'cu-chi', name: 'Xã Củ Chi', centroid_lat: 11.0062, centroid_lng: 106.5128, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-cu-chi'] },
  { id: 'ward-nha-be', slug: 'nha-be', name: 'Xã Nhà Bè', centroid_lat: 10.6948, centroid_lng: 106.7051, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-nha-be'] },
  { id: 'ward-can-gio', slug: 'can-gio', name: 'Xã Cần Giờ', centroid_lat: 10.4112, centroid_lng: 106.9545, source_url: HCMC_2025_RESOLUTION_URL, area_ids: ['area-can-gio'] },
];
