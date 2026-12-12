import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeCrmKpis,
  computeOverdueMinutes,
  formatViewingSlotVi,
  isBoardVisibleLeadSource,
  resolveLeadSourceBadge,
  stageToBoardColumn,
  suggestCommissionAmount,
} from '@/lib/crm';

describe('T25 — CRM domain helpers', () => {
  it('maps stages to the 4 visible Kanban columns and hides closed_lost', () => {
    expect(stageToBoardColumn('new')).toBe('new');
    expect(stageToBoardColumn('contacted')).toBe('new');
    expect(stageToBoardColumn('viewing_scheduled')).toBe('viewing');
    expect(stageToBoardColumn('viewed')).toBe('viewing');
    expect(stageToBoardColumn('deposited')).toBe('deposited');
    expect(stageToBoardColumn('closed_won')).toBe('closed');
    expect(stageToBoardColumn('closed_lost')).toBeNull();
  });

  it('hides click-only leads (zalo_click, call_click) from CRM board', () => {
    expect(isBoardVisibleLeadSource('zalo_click')).toBe(false);
    expect(isBoardVisibleLeadSource('call_click')).toBe(false);
    expect(isBoardVisibleLeadSource('booking')).toBe(true);
    expect(isBoardVisibleLeadSource('consign_form')).toBe(true);
    expect(isBoardVisibleLeadSource('hotline_manual')).toBe(true);
  });

  it('resolves source badges with UTM priority', () => {
    expect(resolveLeadSourceBadge('booking', 'facebook')).toEqual({
      label: 'Nhóm FB',
      tone: 'fb',
    });
    expect(resolveLeadSourceBadge('booking', 'zalo')).toEqual({
      label: 'Zalo',
      tone: 'zalo',
    });
    expect(resolveLeadSourceBadge('booking', null)).toEqual({
      label: 'Website',
      tone: 'website',
    });
    expect(resolveLeadSourceBadge('hotline_manual', null)).toEqual({
      label: 'Hotline',
      tone: 'hotline',
    });
  });

  it('computes suggested commission from listing price and partner rate bp', () => {
    // 3,500,000 VND * 50% (5000 bp) = 1,750,000 VND
    expect(suggestCommissionAmount(3_500_000, 5000)).toBe(1_750_000);
    // 4,200,000 VND * 15% (1500 bp) = 630,000 VND
    expect(suggestCommissionAmount(4_200_000, 1500)).toBe(630_000);
    expect(suggestCommissionAmount(3_500_000, null)).toBeNull();
    expect(suggestCommissionAmount(null, 5000)).toBeNull();
  });

  it('flags overdue new leads after 15 minutes', () => {
    const now = 1_764_560_000;
    expect(computeOverdueMinutes('new', now - 10 * 60, now)).toBeNull();
    expect(computeOverdueMinutes('new', now - 25 * 60, now)).toBe(25);
    expect(computeOverdueMinutes('contacted', now - 60 * 60, now)).toBeNull();
  });

  it('formats viewing slots in ICT (same day vs future date)', () => {
    // 2026-12-01 10:00 ICT = 2026-12-01 03:00 UTC
    const nowSec = Math.floor(Date.UTC(2026, 11, 1, 2, 0, 0) / 1000);
    const sameDaySlot = Math.floor(Date.UTC(2026, 11, 1, 10, 0, 0) / 1000); // 17:00 ICT
    expect(formatViewingSlotVi(sameDaySlot, nowSec)).toBe('Xem 17:00, hôm nay');

    const nextDaySlot = Math.floor(Date.UTC(2026, 11, 2, 3, 0, 0) / 1000); // 10:00 ICT Wed 02/12
    expect(formatViewingSlotVi(nextDaySlot, nowSec)).toBe('Xem 10:00, T4 02/12');
  });

  it('computes CRM KPIs accurately', () => {
    const now = 1_764_560_000;
    const kpis = computeCrmKpis({
      leads: [
        { id: 'l1', stage: 'new', created_at: now - 3600 },
        { id: 'l2', stage: 'viewing_scheduled', created_at: now - 7200 },
        { id: 'l3', stage: 'deposited', created_at: now - 10800 },
        { id: 'l4', stage: 'closed_won', created_at: now - 10 * 86400 }, // last week
      ],
      firstEventAtByLeadId: new Map([
        ['l1', now - 3600 + 10 * 60], // 10 min
        ['l2', now - 7200 + 20 * 60], // 20 min
      ]),
      nowSec: now,
    });

    expect(kpis.leadsThisWeek).toBe(3);
    expect(kpis.leadsDeltaVsLastWeek).toBe(2);
    expect(kpis.leadToViewingNumerator).toBe(3);
    expect(kpis.leadToViewingDenominator).toBe(4);
    expect(kpis.leadToViewingPct).toBe(75);
    expect(kpis.viewingToDepositNumerator).toBe(2);
    expect(kpis.viewingToDepositDenominator).toBe(3);
    expect(kpis.viewingToDepositPct).toBe(67);
    expect(kpis.avgResponseMinutes).toBe(15);
  });

  it('enforces append-only crm_events (no update or delete path in server code)', () => {
    const crmServerPath = path.resolve(process.cwd(), 'src/server/crm.ts');
    const appServerPath = path.resolve(process.cwd(), 'src/server/app.ts');
    const crmSrc = fs.readFileSync(crmServerPath, 'utf8');
    const appSrc = fs.readFileSync(appServerPath, 'utf8');

    expect(crmSrc).not.toMatch(/\.update\(\s*crmEvents\s*\)/);
    expect(crmSrc).not.toMatch(/\.delete\(\s*crmEvents\s*\)/);
    expect(appSrc).not.toMatch(/apiApp\.(put|patch|delete)\([^)]*crm[-_]?events/i);
  });
});
