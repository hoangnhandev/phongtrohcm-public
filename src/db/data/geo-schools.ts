export interface SchoolSeed {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  lat: number;
  lng: number;
  area_id: string;
  source_url: string | null;
}

export const SCHOOLS_SEED: SchoolSeed[] = [
  { id: 'school-hutech', slug: 'dai-hoc-cong-nghe-tphcm-hutech', name: 'Đại học Công nghệ TP.HCM (HUTECH)', short_name: 'HUTECH', lat: 10.8017, lng: 106.7144, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-uef', slug: 'dai-hoc-kinh-te-tai-chinh-uef', name: 'Đại học Kinh tế Tài chính TP.HCM (UEF)', short_name: 'UEF', lat: 10.7972, lng: 106.7099, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-uth', slug: 'dai-hoc-giao-thong-van-tai-tphcm', name: 'Đại học Giao thông Vận tải TP.HCM', short_name: 'UTH', lat: 10.8042, lng: 106.7168, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ftu2', slug: 'dai-hoc-ngoai-thuong-cs2', name: 'Đại học Ngoại thương (CS2)', short_name: 'FTU2', lat: 10.8058, lng: 106.7149, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-vlu', slug: 'dai-hoc-van-lang-cs3', name: 'Đại học Văn Lang (CS3)', short_name: 'VLU', lat: 10.8273, lng: 106.6998, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-bk', slug: 'dai-hoc-bach-khoa-tphcm', name: 'Đại học Bách Khoa TP.HCM', short_name: 'Bách Khoa', lat: 10.7726, lng: 106.6579, area_id: 'area-quan-10', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-huflit', slug: 'dai-hoc-ngoai-ngu-tin-hoc-huflit', name: 'Đại học Ngoại ngữ - Tin học (HUFLIT)', short_name: 'HUFLIT', lat: 10.7763, lng: 106.6672, area_id: 'area-quan-10', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ueh-a', slug: 'dai-hoc-kinh-te-tphcm-ueh', name: 'Đại học Kinh tế TP.HCM (UEH - CS A)', short_name: 'UEH', lat: 10.7852, lng: 106.6946, area_id: 'area-quan-3', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ou', slug: 'dai-hoc-mo-tphcm', name: 'Đại học Mở TP.HCM', short_name: 'OU', lat: 10.7759, lng: 106.6901, area_id: 'area-quan-3', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ussh', slug: 'dai-hoc-khoa-hoc-xa-hoi-nhan-van', name: 'Đại học KHXH & Nhân văn', short_name: 'Nhân Văn', lat: 10.7858, lng: 106.7024, area_id: 'area-quan-1', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hcmul', slug: 'dai-hoc-luat-tphcm', name: 'Đại học Luật TP.HCM', short_name: 'Luật', lat: 10.7669, lng: 106.7059, area_id: 'area-quan-4', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ntt', slug: 'dai-hoc-nguyen-tat-thanh', name: 'Đại học Nguyễn Tất Thành', short_name: 'NTTU', lat: 10.7611, lng: 106.7095, area_id: 'area-quan-4', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hcmus', slug: 'dai-hoc-khoa-hoc-tu-nhien', name: 'Đại học Khoa học Tự nhiên', short_name: 'KHTN', lat: 10.7629, lng: 106.6822, area_id: 'area-quan-5', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hcmue', slug: 'dai-hoc-su-pham-tphcm', name: 'Đại học Sư phạm TP.HCM', short_name: 'Sư Phạm', lat: 10.7614, lng: 106.6823, area_id: 'area-quan-5', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ump', slug: 'dai-hoc-y-duoc-tphcm', name: 'Đại học Y Dược TP.HCM', short_name: 'Y Dược', lat: 10.7556, lng: 106.6656, area_id: 'area-quan-5', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-sgu', slug: 'dai-hoc-sai-gon', name: 'Đại học Sài Gòn', short_name: 'SGU', lat: 10.7599, lng: 106.6821, area_id: 'area-quan-5', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-tdtu', slug: 'dai-hoc-ton-duc-thang', name: 'Đại học Tôn Đức Thắng', short_name: 'TDTU', lat: 10.7327, lng: 106.6991, area_id: 'area-quan-7', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-rmit', slug: 'dai-hoc-rmit-viet-nam', name: 'Đại học RMIT Việt Nam', short_name: 'RMIT', lat: 10.7294, lng: 106.6939, area_id: 'area-quan-7', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-ufm', slug: 'dai-hoc-tai-chinh-marketing-q7', name: 'Đại học Tài chính - Marketing (UFM)', short_name: 'UFM', lat: 10.7421, lng: 106.7165, area_id: 'area-quan-7', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-stu', slug: 'dai-hoc-cong-nghe-sai-gon', name: 'Đại học Công nghệ Sài Gòn (STU)', short_name: 'STU', lat: 10.7381, lng: 106.6778, area_id: 'area-quan-8', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-iuh', slug: 'dai-hoc-cong-nghiep-tphcm', name: 'Đại học Công nghiệp TP.HCM (IUH)', short_name: 'IUH', lat: 10.8222, lng: 106.6875, area_id: 'area-go-vap', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-huit', slug: 'dai-hoc-cong-thuong-tphcm', name: 'Đại học Công Thương TP.HCM (HUIT)', short_name: 'HUIT', lat: 10.8062, lng: 106.6288, area_id: 'area-tan-phu', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-vaa', slug: 'hoc-vien-hang-khong-viet-nam', name: 'Học viện Hàng không Việt Nam', short_name: 'Học viện HK', lat: 10.8001, lng: 106.6658, area_id: 'area-tan-binh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hcmute', slug: 'dai-hoc-su-pham-ky-thuat-tphcm', name: 'Đại học Sư phạm Kỹ thuật TP.HCM', short_name: 'SPKT', lat: 10.8506, lng: 106.7719, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-uit', slug: 'dai-hoc-cong-nghe-thong-tin-uit', name: 'Đại học Công nghệ Thông tin (UIT)', short_name: 'UIT', lat: 10.87, lng: 106.8031, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hcmiu', slug: 'dai-hoc-quoc-te-dhqg', name: 'Đại học Quốc tế (ĐHQG TP.HCM)', short_name: 'IU', lat: 10.8776, lng: 106.8016, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-uel', slug: 'dai-hoc-kinh-te-luat-uel', name: 'Đại học Kinh tế - Luật (UEL)', short_name: 'UEL', lat: 10.8706, lng: 106.7782, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-nlu', slug: 'dai-hoc-nong-lam-tphcm', name: 'Đại học Nông Lâm TP.HCM', short_name: 'Nông Lâm', lat: 10.8713, lng: 106.7916, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hub', slug: 'dai-hoc-ngan-hang-tphcm', name: 'Đại học Ngân hàng TP.HCM (HUB)', short_name: 'Ngân Hàng', lat: 10.8588, lng: 106.7634, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-fpt', slug: 'dai-hoc-fpt-tphcm', name: 'Đại học FPT TP.HCM', short_name: 'FPTU', lat: 10.8411, lng: 106.8099, area_id: 'area-thu-duc', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-hiu', slug: 'dai-hoc-quoc-te-hong-bang', name: 'Đại học Quốc tế Hồng Bàng (HIU)', short_name: 'HIU', lat: 10.7995, lng: 106.7068, area_id: 'area-binh-thanh', source_url: null /* TODO: verify real OSM feature URL */ },
  { id: 'school-vhu', slug: 'dai-hoc-van-hien', name: 'Đại học Văn Hiến', short_name: 'VHU', lat: 10.7429, lng: 106.6458, area_id: 'area-binh-chanh', source_url: null /* TODO: verify real OSM feature URL */ },
];
