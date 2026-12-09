-- USD and EUR alongside the rand across Quintara. Additive only.
-- Prices, payments and ledger lines keep their own currency (the ledger already converts foreign amounts to rand at
-- the rate on their date). People may choose to see prices in rand, dollars or euros, converted at reference rates.
INSERT INTO currencies (code, name) VALUES ('ZAR', 'South African rand'), ('USD', 'US dollar'), ('EUR', 'Euro')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

ALTER TABLE users ADD COLUMN IF NOT EXISTS display_currency CHAR(3) CHECK (display_currency IS NULL OR display_currency IN ('ZAR', 'USD', 'EUR'));
