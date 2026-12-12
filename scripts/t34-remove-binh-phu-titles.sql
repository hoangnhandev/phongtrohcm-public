-- T34 (issue #66, Nhân 09/12): Remove "Bình Phú" from titles of the 3 listings at 204/131/8 An Dương Vương.
-- Keep ward_id and area_id unchanged. Idempotent: safe to run multiple times.

-- 1. Check before
SELECT id, title, house_number, area_id, ward_id
FROM listings
WHERE house_number LIKE '%204/131/8%'
  AND title LIKE '%Bình Phú%';

-- 2. Update titles (idempotent)
UPDATE listings
SET
  title = TRIM(
    REPLACE(
      REPLACE(
        REPLACE(
          REPLACE(title, ' - Bình Phú', ''),
          ', Bình Phú', ''
        ),
        'Bình Phú, ', ''
      ),
      'Bình Phú', ''
    )
  ),
  updated_at = datetime('now')
WHERE house_number LIKE '%204/131/8%'
  AND title LIKE '%Bình Phú%';

-- 3. Check after
SELECT id, title, house_number, area_id, ward_id
FROM listings
WHERE house_number LIKE '%204/131/8%';
