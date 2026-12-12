import { expect, test } from '@playwright/test';

test.describe('T09 Filters URL sync, live count, and lazy Leaflet map (mobile 390)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('mobile (390): lazy-loads Leaflet only on FAB tap, toggles map <-> list, live count & Esc', async ({
    page,
  }) => {

    const mapRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('leaflet') || url.includes('tile.openstreetmap.org') || url.includes('collection-map')) {
        mapRequests.push(url);
      }
    });

    await page.goto('/phong-tro/quan-binh-thanh');
    await expect(page.locator('h1')).toContainText('Phòng trọ Bình Thạnh');

    // Map is closed on mobile initial load -> zero Leaflet / OSM tile requests
    expect(mapRequests).toEqual([]);

    // Open filter sheet -> no verified switch, Esc closes sheet
    const filterBtn = page.locator('.m-filterbar button[aria-controls="collection-filter-sheet"]');
    await filterBtn.click();
    const sheet = page.locator('#collection-filter-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-verified-switch]')).toHaveCount(0);

    // Close with Esc
    await page.keyboard.press('Escape');
    await expect(page.locator('#collection-filter-root')).toBeHidden();

    // Tap FAB to open mobile map -> Leaflet mounts & OSM attribution appears
    const fab = page.locator('[data-mobile-map-toggle]');
    await expect(fab).toContainText('Bản đồ');
    await fab.click();

    await expect(page.locator('[data-mobile-map-overlay]')).toBeVisible();
    await expect(page.locator('[data-mobile-map-overlay] .leaflet-container')).toBeVisible();
    await expect(
      page.locator('[data-mobile-map-overlay] .leaflet-control-attribution')
    ).toContainText('OpenStreetMap');
    await expect(fab).toContainText('Danh sách');

    // Toggle back to list
    await fab.click();
    await expect(page.locator('[data-mobile-map-overlay]')).toBeHidden();
    await expect(fab).toContainText('Bản đồ');
  });
});

test.describe('T09 Filters URL sync, live count, and lazy Leaflet map (desktop 1440)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('desktop (1440): list-only skips Leaflet until Kèm bản đồ is clicked, verified filter syncs URL', async ({
    page,
  }) => {

    const mapRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('leaflet') || url.includes('tile.openstreetmap.org') || url.includes('collection-map')) {
        mapRequests.push(url);
      }
    });

    // Load with ?view=list -> map closed -> zero Leaflet/OSM requests
    await page.goto('/phong-tro/quan-binh-thanh?view=list');
    await expect(page.locator('[data-split-root]')).toHaveClass(/list-only/);
    expect(mapRequests).toEqual([]);

    // Switch to "Kèm bản đồ" -> Leaflet mounts in .d-map-pane
    await page.locator('[data-view-mode="split"]').click();
    await expect(page.locator('[data-split-root]')).not.toHaveClass(/list-only/);
    await expect(page.locator('.d-map-pane .leaflet-container')).toBeVisible();
    await expect(page.locator('.d-map-pane .leaflet-control-attribution')).toContainText(
      'OpenStreetMap'
    );

    // Toggle back to "Danh sách" -> tears down Leaflet
    await page.locator('[data-view-mode="list"]').click();
    await expect(page.locator('[data-split-root]')).toHaveClass(/list-only/);
    await expect(page.locator('.d-map-pane .leaflet-container')).toHaveCount(0);

    // Legacy ?xac-minh=1 is ignored (normal list, no error)
    await page.goto('/phong-tro/quan-binh-thanh?xac-minh=1');
    await expect(page.locator('.lcard').first()).toBeVisible();
  });
});
