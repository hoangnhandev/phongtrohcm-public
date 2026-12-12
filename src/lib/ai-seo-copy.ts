import { formatPriceCard } from './home-helpers';
import {
  formatUpdatedDateVi,
  median,
  MIN_INSIGHTS_LISTINGS,
  mode,
  type DistrictPriceInsights,
} from './price-insights';

export interface FaqItem {
  question: string;
  answer: string;
}

export interface SchoolListingSnapshot {
  price_month: number;
  deposit_months?: number | null;
  ward_name?: string | null;
  area_name?: string | null;
  updated_at?: number | null;
}

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`;
}

export function buildDistrictAnswerCopy(insights: DistrictPriceInsights): string {
  if (!insights.hasEnoughData || insights.minPrice === null || insights.maxPrice === null || insights.medianPrice === null) {
    return `Khu vực ${insights.areaName} hiện có ít tin đang hiển thị (dưới ${MIN_INSIGHTS_LISTINGS} tin). Bạn có thể xem thêm phòng trọ đang cho thuê trên toàn TP.HCM.`;
  }

  const parts: string[] = [
    `Giá phòng trọ ở ${insights.areaName} hiện từ ${formatPriceCard(insights.minPrice)} đến ${formatPriceCard(insights.maxPrice)}/tháng, phổ biến khoảng ${formatPriceCard(insights.medianPrice)} (${insights.count} tin đang hiển thị).`,
  ];

  const details: string[] = [];
  if (insights.elecMedianPerKwh !== null) {
    details.push(`Điện thường ${formatVnd(insights.elecMedianPerKwh)}/kWh`);
  } else if (insights.elecStateOrIncludedShare !== null && insights.elecStateOrIncludedShare >= 0.5) {
    details.push('Đa số phòng tính điện giá nhà nước hoặc đã bao gồm');
  }

  if (insights.typicalDepositMonths !== null) {
    details.push(`cọc phổ biến ${insights.typicalDepositMonths} tháng`);
  }

  if (details.length > 0) {
    parts.push(`${details.join(', ')}.`);
  }

  if (insights.latestUpdatedLabel) {
    parts.push(`Cập nhật ngày ${insights.latestUpdatedLabel}.`);
  }

  return parts.join(' ');
}

export function buildSchoolAnswerCopy(input: {
  schoolName: string;
  items: SchoolListingSnapshot[];
}): string {
  const valid = input.items.filter((i) => Number.isFinite(i.price_month) && i.price_month > 0);
  if (valid.length < MIN_INSIGHTS_LISTINGS) {
    return `Khu vực quanh ${input.schoolName} hiện có ít tin đang hiển thị. Bạn có thể xem thêm phòng trọ đang cho thuê trên toàn TP.HCM.`;
  }

  const prices = valid.map((i) => i.price_month);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const medP = median(prices) ?? minP;

  const locations = Array.from(
    new Set(
      valid
        .map((i) => i.ward_name || i.area_name)
        .filter((v): v is string => Boolean(v && v.trim()))
    )
  ).slice(0, 3);

  const parts: string[] = [
    `Phòng trọ gần ${input.schoolName} hiện có giá từ ${formatPriceCard(minP)} đến ${formatPriceCard(maxP)}/tháng, phổ biến khoảng ${formatPriceCard(medP)} (${valid.length} tin đang hiển thị).`,
  ];

  if (locations.length > 0) {
    parts.push(`Các tin hiện tập trung tại ${locations.join(', ')}.`);
  }

  const latestTs = valid.reduce<number | null>((acc, item) => {
    if (!item.updated_at || !Number.isFinite(item.updated_at)) return acc;
    return acc === null || item.updated_at > acc ? item.updated_at : acc;
  }, null);
  const dateLabel = formatUpdatedDateVi(latestTs);
  if (dateLabel) {
    parts.push(`Cập nhật ngày ${dateLabel}.`);
  }

  return parts.join(' ');
}

const ANTI_SCAM_FAQ: FaqItem = {
  question: 'Làm sao tránh lừa cọc khi thuê phòng trọ?',
  answer:
    'Không chuyển khoản giữ chỗ hoặc đặt cọc trước khi xem phòng trực tiếp. Khi xem phòng, cần kiểm tra kỹ tình trạng phòng, các khoản điện nước, điều khoản hoàn cọc trong hợp đồng và chỉ giao dịch khi đã xác nhận rõ ràng thông tin.',
};

const MODERATION_FAQ: FaqItem = {
  question: 'Tin trên phongtrohcm.com có được kiểm duyệt không?',
  answer:
    'Người đăng cần xác minh số điện thoại qua OTP và tin đăng được quản trị viên kiểm duyệt trước khi hiển thị công khai.',
};

export function buildDistrictFaqs(insights: DistrictPriceInsights): FaqItem[] {
  const faqs: FaqItem[] = [];

  if (!insights.hasEnoughData || insights.minPrice === null || insights.maxPrice === null || insights.medianPrice === null) {
    faqs.push({
      question: `Giá phòng trọ ${insights.areaName} bao nhiêu?`,
      answer: `Khu vực ${insights.areaName} hiện chưa đủ dữ liệu thống kê (cần ít nhất ${MIN_INSIGHTS_LISTINGS} tin đang hiển thị). Bạn có thể xem thêm các quận khác tại trang Phòng trọ TP.HCM.`,
    });
    faqs.push({
      question: `Điện nước ở trọ ${insights.areaName} tính thế nào?`,
      answer:
        'Mỗi tin đăng trên phongtrohcm.com đều công khai 5 khoản chi phí hàng tháng gồm điện, nước, gửi xe, wifi và rác để bạn kiểm tra trực tiếp trên từng phòng.',
    });
    faqs.push(MODERATION_FAQ);
    faqs.push(ANTI_SCAM_FAQ);
    return faqs;
  }

  faqs.push({
    question: `Giá phòng trọ ${insights.areaName} bao nhiêu?`,
    answer: `Theo ${insights.count} tin đang hiển thị tại ${insights.areaName}, giá thuê dao động từ ${formatPriceCard(insights.minPrice)} đến ${formatPriceCard(insights.maxPrice)}/tháng, mức phổ biến khoảng ${formatPriceCard(insights.medianPrice)}/tháng.`,
  });

  if (insights.typicalDepositMonths !== null) {
    faqs.push({
      question: `Cọc mấy tháng là bình thường khi thuê trọ ở ${insights.areaName}?`,
      answer: `Mức cọc phổ biến nhất tại ${insights.areaName} là ${insights.typicalDepositMonths} tháng tiền phòng.`,
    });
  } else {
    faqs.push({
      question: `Cọc mấy tháng là bình thường khi thuê trọ ở ${insights.areaName}?`,
      answer:
        'Mức cọc do chủ nhà quy định và ghi trong hợp đồng; tin trên phongtrohcm.com chưa ghi số tháng cọc, bạn hỏi rõ trước khi xem phòng và chỉ đặt cọc sau khi đã xem phòng (xem thêm tại /huong-dan/tranh-lua-coc).',
    });
  }

  const utilityParts: string[] = [];
  if (insights.elecMedianPerKwh !== null) {
    utilityParts.push(`điện khoảng ${formatVnd(insights.elecMedianPerKwh)}/kWh`);
  }
  if (insights.elecStateOrIncludedCount > 0) {
    utilityParts.push(`${insights.elecStateOrIncludedCount} tin tính điện giá nhà nước hoặc đã bao gồm`);
  }
  if (insights.waterMedianPerPerson !== null) {
    utilityParts.push(`nước theo người khoảng ${formatVnd(insights.waterMedianPerPerson)}/người`);
  }
  if (insights.waterMedianPerM3 !== null) {
    utilityParts.push(`nước theo khối khoảng ${formatVnd(insights.waterMedianPerM3)}/m³`);
  }
  if (utilityParts.length > 0) {
    faqs.push({
      question: `Điện nước ở trọ ${insights.areaName} tính thế nào?`,
      answer: `Dựa trên dữ liệu tin đang hiển thị tại ${insights.areaName}: ${utilityParts.join('; ')}.`,
    });
  } else {
    faqs.push({
      question: `Điện nước ở trọ ${insights.areaName} tính thế nào?`,
      answer:
        'Mỗi tin đăng trên phongtrohcm.com đều công khai 5 khoản chi phí hàng tháng gồm điện, nước, gửi xe, wifi và rác để bạn kiểm tra trực tiếp trên từng phòng.',
    });
  }

  const amenityParts: string[] = [];
  if (insights.parkingMedian !== null) {
    const freeNote = insights.parkingFreeCount > 0 ? ` (${insights.parkingFreeCount} tin ghi miễn phí)` : '';
    amenityParts.push(
      insights.parkingMedian === 0
        ? `gửi xe có ${insights.parkingFreeCount} tin ghi miễn phí`
        : `gửi xe phổ biến khoảng ${formatVnd(insights.parkingMedian)}/tháng${freeNote}`
    );
  }
  if (insights.wifiMedian !== null) {
    const freeNote = insights.wifiFreeCount > 0 ? ` (${insights.wifiFreeCount} tin ghi miễn phí)` : '';
    amenityParts.push(
      insights.wifiMedian === 0
        ? `wifi có ${insights.wifiFreeCount} tin ghi miễn phí`
        : `wifi phổ biến khoảng ${formatVnd(insights.wifiMedian)}/tháng${freeNote}`
    );
  }
  if (amenityParts.length > 0) {
    faqs.push({
      question: `Gửi xe và wifi ở trọ ${insights.areaName} có miễn phí không?`,
      answer: `Tại ${insights.areaName}, ${amenityParts.join(', ')}.`,
    });
  }

  faqs.push(MODERATION_FAQ);
  faqs.push(ANTI_SCAM_FAQ);
  return faqs;
}

export function buildSchoolFaqs(input: {
  schoolName: string;
  items: SchoolListingSnapshot[];
}): FaqItem[] {
  const valid = input.items.filter((i) => Number.isFinite(i.price_month) && i.price_month > 0);
  const faqs: FaqItem[] = [];

  const locations = Array.from(
    new Set(
      valid
        .map((i) => i.ward_name || i.area_name)
        .filter((v): v is string => Boolean(v && v.trim()))
    )
  ).slice(0, 4);

  if (locations.length > 0) {
    faqs.push({
      question: `Thuê trọ gần ${input.schoolName} nên ở khu nào?`,
      answer: `Các phòng trọ đang hiển thị gần ${input.schoolName} hiện tập trung tại ${locations.join(', ')}.`,
    });
  } else {
    faqs.push({
      question: `Thuê trọ gần ${input.schoolName} nên ở khu nào?`,
      answer: `Khu vực quanh ${input.schoolName} hiện có ít tin đang hiển thị; bạn có thể xem thêm phòng trọ theo quận tại /phong-tro.`,
    });
  }

  if (valid.length >= MIN_INSIGHTS_LISTINGS) {
    const prices = valid.map((i) => i.price_month);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const medP = median(prices) ?? minP;
    faqs.push({
      question: `Giá phòng trọ gần ${input.schoolName} bao nhiêu?`,
      answer: `Theo ${valid.length} tin đang hiển thị gần ${input.schoolName}, giá thuê từ ${formatPriceCard(minP)} đến ${formatPriceCard(maxP)}/tháng, phổ biến khoảng ${formatPriceCard(medP)}/tháng.`,
    });
  } else {
    faqs.push({
      question: `Giá phòng trọ gần ${input.schoolName} bao nhiêu?`,
      answer: `Khu vực quanh ${input.schoolName} hiện chưa đủ dữ liệu thống kê (cần ít nhất ${MIN_INSIGHTS_LISTINGS} tin đang hiển thị).`,
    });
  }

  const deposits = valid
    .map((i) => i.deposit_months)
    .filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d > 0);
  const typicalDeposit = deposits.length >= MIN_INSIGHTS_LISTINGS ? mode(deposits) : null;
  if (typicalDeposit !== null) {
    faqs.push({
      question: `Cọc mấy tháng khi thuê trọ gần ${input.schoolName}?`,
      answer: `Mức cọc phổ biến nhất ở các tin gần ${input.schoolName} là ${typicalDeposit} tháng tiền phòng.`,
    });
  }

  faqs.push({
    question: `Điện nước ở trọ gần ${input.schoolName} tính thế nào?`,
    answer:
      'Mỗi tin đăng trên phongtrohcm.com đều công khai 5 khoản chi phí hàng tháng gồm điện, nước, gửi xe, wifi và rác để bạn kiểm tra trực tiếp trên từng phòng.',
  });
  faqs.push(MODERATION_FAQ);
  faqs.push(ANTI_SCAM_FAQ);
  return faqs;
}

export function buildDatasetJsonLd(
  insights: DistrictPriceInsights,
  canonicalUrl: string
): Record<string, unknown> | null {
  if (!insights.hasEnoughData || insights.minPrice === null || insights.maxPrice === null || insights.medianPrice === null) {
    return null;
  }

  const variables: Array<Record<string, unknown>> = [
    {
      '@type': 'PropertyValue',
      name: 'Giá thuê tối thiểu',
      value: insights.minPrice,
      unitText: 'VND',
    },
    {
      '@type': 'PropertyValue',
      name: 'Giá thuê trung vị',
      value: insights.medianPrice,
      unitText: 'VND',
    },
    {
      '@type': 'PropertyValue',
      name: 'Giá thuê tối đa',
      value: insights.maxPrice,
      unitText: 'VND',
    },
  ];

  if (insights.elecMedianPerKwh !== null) {
    variables.push({
      '@type': 'PropertyValue',
      name: 'Giá điện trung vị',
      value: insights.elecMedianPerKwh,
      unitText: 'VND/kWh',
    });
  }
  if (insights.waterMedianPerPerson !== null) {
    variables.push({
      '@type': 'PropertyValue',
      name: 'Giá nước theo người trung vị',
      value: insights.waterMedianPerPerson,
      unitText: 'VND/người',
    });
  }
  if (insights.waterMedianPerM3 !== null) {
    variables.push({
      '@type': 'PropertyValue',
      name: 'Giá nước theo khối trung vị',
      value: insights.waterMedianPerM3,
      unitText: 'VND/m3',
    });
  }
  if (insights.parkingMedian !== null) {
    variables.push({
      '@type': 'PropertyValue',
      name: 'Phí gửi xe trung vị',
      value: insights.parkingMedian,
      unitText: 'VND',
    });
  }
  if (insights.wifiMedian !== null) {
    variables.push({
      '@type': 'PropertyValue',
      name: 'Phí wifi trung vị',
      value: insights.wifiMedian,
      unitText: 'VND',
    });
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: `Giá thuê phòng trọ thực tế tại ${insights.areaName}, TP.HCM`,
    description: `Thống kê giá thuê phòng trọ, tiền điện, nước, gửi xe và wifi từ ${insights.count} tin đang hiển thị tại ${insights.areaName}, Thành phố Hồ Chí Minh.`,
    url: canonicalUrl,
    dateModified: insights.latestUpdatedAt
      ? new Date(insights.latestUpdatedAt).toISOString()
      : new Date().toISOString(),
    isAccessibleForFree: true,
    creator: {
      '@type': 'Organization',
      name: 'phongtrohcm.com',
      url: 'https://phongtrohcm.com',
    },
    spatialCoverage: {
      '@type': 'Place',
      name: `${insights.areaName}, Thành phố Hồ Chí Minh`,
    },
    variableMeasured: variables,
  };
}

export function buildFaqPageJsonLd(faqs: FaqItem[]): Record<string, unknown> | null {
  if (faqs.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}
