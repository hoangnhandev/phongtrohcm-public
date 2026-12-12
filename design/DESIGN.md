---
version: alpha
name: phongtrohcm.com
description: Mobile-first design system for a trustworthy room-rental platform in Ho Chi Minh City. Calm teal brand, one orange signal, Vietnamese-first copy.
colors:
  primary: "#0E4D5C"
  primary-press: "#0A3A45"
  primary-600: "#1F6B7B"
  primary-100: "#D6E8EB"
  primary-50: "#EEF6F7"
  on-primary: "#FFFFFF"
  signal: "#FF7A1A"
  signal-ink: "#B84D00"
  signal-50: "#FFF1E6"
  ink: "#12232A"
  ink-2: "#4A5D65"
  ink-3: "#5B6E76"
  line: "#E2E8EA"
  line-2: "#CBD5D8"
  canvas: "#F4F6F6"
  surface: "#FFFFFF"
  success: "#127A4B"
  success-50: "#E8F5EE"
  warning-ink: "#7A4A00"
  warning-50: "#FFF6E5"
  danger: "#B42318"
  danger-50: "#FDECEA"
  zalo: "#0068FF"
  wordmark-gray: "#8A9AA0"
typography:
  display-desktop:
    fontFamily: Be Vietnam Pro
    fontSize: 52px
    fontWeight: 700
    lineHeight: 62px
    letterSpacing: -0.025em
  display:
    fontFamily: Be Vietnam Pro
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.02em
  large-title:
    fontFamily: Be Vietnam Pro
    fontSize: 30px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.02em
  title-1:
    fontFamily: Be Vietnam Pro
    fontSize: 22px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.015em
  title-2:
    fontFamily: Be Vietnam Pro
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.01em
  headline:
    fontFamily: Be Vietnam Pro
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  body:
    fontFamily: Be Vietnam Pro
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
  callout:
    fontFamily: Be Vietnam Pro
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
  footnote:
    fontFamily: Be Vietnam Pro
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
  caption:
    fontFamily: Be Vietnam Pro
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  price-detail:
    fontFamily: Be Vietnam Pro
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.01em
    fontFeature: '"tnum" 1'
  price-card:
    fontFamily: Be Vietnam Pro
    fontSize: 19px
    fontWeight: 700
    lineHeight: 26px
    fontFeature: '"tnum" 1'
rounded:
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  sheet: 20px
  full: 999px
spacing:
  "1": 4px
  "2": 8px
  "3": 12px
  "4": 16px
  "5": 20px
  "6": 24px
  "8": 32px
  "10": 40px
  "12": 48px
  "16": 64px
  page-gutter-mobile: 16px
  page-gutter-desktop: 32px
  container-max: 1280px
  tap-min: 44px
motion:
  press:
    duration: 160ms
    timingFunction: cubic-bezier(.23,1,.32,1)
  state-change:
    duration: 200ms
    timingFunction: cubic-bezier(.23,1,.32,1)
  surface-enter:
    duration: 320ms
    timingFunction: cubic-bezier(.32,.72,0,1)
  surface-exit:
    duration: 220ms
    timingFunction: cubic-bezier(.32,.72,0,1)
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.headline}"
    rounded: "{rounded.md}"
    height: 48px
    padding: 0 20px
  button-primary-hover:
    backgroundColor: "{colors.primary-press}"
  button-tonal:
    backgroundColor: "{colors.primary-50}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    height: 48px
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: 48px
  button-zalo:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.zalo}"
    rounded: "{rounded.md}"
    height: 48px
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    height: 44px
  chip-selected:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
  badge-owner-verified:
    backgroundColor: "{colors.primary-50}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    height: 24px
  badge-managed:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    height: 24px
  listing-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: 14px 16px 16px
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: 52px
  input-error:
    backgroundColor: "#FFFBFA"
    textColor: "{colors.danger}"
  notice-deposit-warning:
    backgroundColor: "{colors.warning-50}"
    textColor: "{colors.warning-ink}"
    rounded: "{rounded.md}"
    padding: 14px 16px
  bottom-sheet:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sheet}"
  tab-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-3}"
    height: 84px
  footer:
    backgroundColor: "{colors.primary-press}"
    textColor: "#C9DCE0"
---

# phongtrohcm.com design system

Source files: `@assets/app.css` (tokens + components), `@assets/logo-horizontal.svg`, mockups in `mockups/`, screenshots in `screens/`.

## Overview

phongtrohcm.com sells one idea: **phòng trọ đáng tin** (rooms you can trust). Competitors (Phongtro123, Nhà Tốt, Mogi) win on volume; tenants still lose money to fake deposits, stolen photos, hidden fees and stale listings. Every screen should feel calm, factual and verified, like a good bank or Apple's own apps, never like a classifieds board shouting VIP banners.

- Audience: students and young workers renting in HCMC (about 76% on phones), plus landlords posting rooms, plus our own admin team.
- Personality: honest, clear, warm. Quiet surfaces, real photos, numbers that add up.
- Platform: mobile web first (390 px design width, iOS conventions: tab bar, large titles, bottom sheets, 44 px targets), then desktop 1440 with a 1280 container.
- Trust is shown, not claimed: badges link to what was checked and when; prices always include the cost breakdown.

## Colors

Teal `primary` (#0E4D5C) is the single interactive tint: primary buttons, selected chips, links, verified badges. Orange `signal` (#FF7A1A) comes from the logo pin and is reserved for small signals: the logo pin, a saved-heart, the selected map pin, focus rings. Orange is never a text color on white (2.6:1); use `signal-ink` (#B84D00, 5.1:1) when orange text is unavoidable.

- Text: `ink` (#12232A) for body, `ink-2` (#4A5D65, 6.9:1) for secondary, `ink-3` (#5B6E76, at least 4.5:1 on white and canvas) for meta and placeholders.
- Surfaces: `canvas` (#F4F6F6) page ground, `surface` white cards, hairlines `line` / `line-2`.
- Status: `success` for "Còn trống" and verified checks, `warning-*` for the deposit warning and expiring listings, `danger` for errors, rejections and high-risk flags.
- `zalo` (#0068FF) only on the Zalo contact button (third-party brand). No violet, no gradients.

## Typography

One family: **Be Vietnam Pro** (designed for Vietnamese diacritics; self-host Regular 400, Medium 500, SemiBold 600, Bold 700). Line heights are generous (1.4–1.5) so stacked diacritics (ễ, ử, ậ) never collide. Prices use tabular numerals.

- Price format: cards `4,2 triệu /tháng`; detail `4.200.000đ /tháng`; dates `dd/mm/yyyy`, times `10:00`.
- Minimum size 12 px (caption). Body 16 px so iOS Safari never zooms inputs.
- Headings use `text-wrap: balance`; no eyebrow/kicker labels above headings.

## Layout

4 px base grid (`spacing` tokens). Mobile gutter 16 px; desktop gutter 32 px in a 1280 px container. Sections are separated by 32 px (mobile) / 64 px (desktop); groups inside sections by 12–16 px.

- Mobile chrome: 56 px top bar (logo + favorites + menu), 84 px bottom tab bar (Tìm phòng, Yêu thích, Đăng phòng, Tài khoản), sticky action bar on listing detail.
- District page: sticky search + filter chips under the top bar; floating "Bản đồ / Danh sách" toggle above the tab bar. Desktop: list (2 columns) + map (560 px) split.
- Listing detail desktop: 5-photo mosaic, content column + 400 px sticky booking card.
- Admin: 248 px sidebar, 72 px page header, content on canvas.

## Elevation & Depth

Three soft shadows only: `sh-1` resting cards, `sh-2` hover and floating controls, `sh-3` sheets and the map preview card. All have a y-offset and blur; no hard offset shadows, no glow halos. Translucent white bars (92–96% with blur) only for top bar, tab bar and action bar.

## Shapes

`rounded.sm` 8 for badges, `md` 12 for buttons and inputs, `lg` 16 for cards and groups, `xl` 24 for hero media and brand bands, `sheet` 20 for bottom-sheet top corners, `full` for chips and map pins. Icons: Lucide, 1.9 stroke, 16/20/24 px.

## Motion & Micro-interactions

Motion confirms, it never decorates.

- Press: buttons scale to 0.97 in 160 ms with a strong ease-out.
- Cards lift 2 px on hover only on hover-capable devices.
- Bottom sheets rise in 320 ms and dismiss faster (220 ms); swipe-down and Esc close them; focus is trapped inside.
- No scroll-triggered fades, no carousels on autoplay. `prefers-reduced-motion` turns transitions off.

## Voice & Content Strategy

Vietnamese first, plain and specific. Address tenants neutrally ("bạn"), landlords politely ("anh chị").

- Lead with the promise: "Phòng trọ thật, giá rõ, xem rồi mới cọc."
- Controls say what happens: "Đặt lịch xem", "Xác nhận lịch: 10:00, Thứ Ba 01/12", "Xem 38 phòng".
- Errors name the fix: "Vui lòng nhập phí rác. Nếu miễn phí, nhập 0."
- Always repeat the safety rule near money: "Chưa xem phòng thì chưa cọc."
- Never write "chính chủ"; the badges carry that meaning with evidence.
- Footer credit is exactly: "một sản phẩm của HOANGNHAN".

## Components

- **Listing card**: 4:3 real photo; top-left one badge (managed beats owner-verified); top-right 44 px save button; bottom-right media count (Video · ảnh). Body: price, two-line title, ward + old district, distance to the nearest school, then a hairline and the five mandatory costs (Điện, Nước, Xe, Wifi, Rác).
- **Badges**: "Do phongtrohcm.com quản lý" (solid teal, logo icon) means partner-managed listings where our team coordinates viewings. Self-posting landlords verify their phone number via OTP to log in and post; "Đã xác minh chủ" is removed. On photos use the white variant.
- **Cost breakdown**: grouped list, one row per cost with icon, short note and value + unit; footer row with "Ước tính mỗi tháng" and a people stepper.
- **Deposit warning**: amber notice with triangle-alert, always on detail, booking success and cross-posts.
- **Sticky action bar (detail)**: Zalo (outline blue) · Gọi (icon) · Đặt lịch xem (primary, fills the rest).
- **Bottom sheet**: grabber, 44 px close, centered 17 px title, scrollable body, sticky footer with one primary button that restates the choice.
- **Filters**: chips for quick filters; "Lọc" opens a sheet with the verified-only switch first, price histogram + range, phường chips, area and furniture segmented controls; footer shows the live result count.
- **Landlord form**: 5 steps (Thông tin, Vị trí, Chi phí, Ảnh, Xem lại) with progress bar and autosave. Cost fields are required; 0 is a valid answer; "Tiếp tục" stays disabled until all are filled. Live preview of what tenants will see.
- **My listings**: availability switch per room (Còn trống / Đã cho thuê), status badge, expiry nudge "Xác nhận còn trống trước dd/mm".
- **Admin moderation**: queue sorted by risk, side-by-side evidence (duplicate photos, price vs. ward median, deposit-before-viewing phrases, owner docs), actions Từ chối / Yêu cầu sửa / Duyệt with a reason sent to the poster.
- **CRM board**: 4 columns Lead mới → Hẹn xem phòng → Đã cọc → Đã chốt; each move is logged for commission reconciliation; overdue leads get a red outline.

## Do's and Don'ts

Do:
- Show the full cost breakdown wherever a price appears.
- Use real, recent photos with their capture date; label stand-ins in mockups.
- Keep every tap target at least 44 × 44 px and text contrast at least 4.5:1.
- Keep one primary action per screen.

Don't:
- Don't use orange for text, large fills or primary buttons.
- Don't let paid placement skip moderation, or style paid listings louder than verified ones.
- Don't add emoji as icons, gradient text, eyebrow labels or stock "happy tenant" photos.
- Don't publish a district page (index) until it has 5–10 real listings; build it, keep it noindex.
