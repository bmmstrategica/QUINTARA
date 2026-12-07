-- Quintara, migration 0052: Maison Quintara's departments. A piece belongs to one department (Clothing, Accessories,
-- Leather goods, Jewellery and watches, Art, Home and living, Fragrance and beauty, Books and stationery, Gifts and
-- sets) and, within it, a subcategory. Pieces filed under the earlier free-text categories move to their department.
ALTER TABLE products ADD COLUMN subcategory TEXT NOT NULL DEFAULT '' CHECK (char_length(subcategory) <= 60);

UPDATE products SET subcategory = category, category = 'Art' WHERE category IN ('Limited editions', 'Prints', 'Photography', 'Sculpture');
UPDATE products SET category = 'Art' WHERE category ILIKE 'art%';
UPDATE products SET category = 'Home and living' WHERE category IN ('Home', 'Living', 'Home and living', 'Home & living');
UPDATE products SET category = 'Leather goods' WHERE category IN ('Leather', 'Leather goods', 'Bags');
UPDATE products SET category = 'Fragrance and beauty' WHERE category IN ('Fragrance', 'Beauty', 'Fragrance and beauty');
UPDATE products SET category = 'Clothing' WHERE category IN ('Clothing', 'Apparel', 'Fashion', 'Ready-to-wear');
UPDATE products SET category = 'Jewellery and watches' WHERE category IN ('Jewellery', 'Jewelry', 'Watches');
UPDATE products SET category = 'Books and stationery' WHERE category IN ('Books', 'Stationery');
-- A weekender or other bag filed under Accessories belongs with leather goods.
UPDATE products SET category = 'Leather goods', subcategory = 'Travel' WHERE category = 'Accessories' AND title ~* '(weekender|holdall|bag|tote|luggage)';
UPDATE products SET subcategory = 'Scarves' WHERE category = 'Accessories' AND title ~* 'scarf' AND subcategory = '';
UPDATE products SET subcategory = 'Candles' WHERE category = 'Home and living' AND title ~* 'candle' AND subcategory = '';
-- Anything else keeps its old category as its subcategory, under Gifts and sets until staff move it.
UPDATE products SET subcategory = left(category, 60), category = 'Gifts and sets'
 WHERE category NOT IN ('Clothing', 'Accessories', 'Leather goods', 'Jewellery and watches', 'Art', 'Home and living', 'Fragrance and beauty', 'Books and stationery', 'Gifts and sets');
CREATE INDEX products_category_idx ON products (market_id, category);
