-- Run from the directory of a single baseline edition, including its numbered updates.
CREATE OR REPLACE VIEW pubmed_current AS
SELECT * EXCLUDE (ordinal, op, row_num) FROM (
  SELECT *, row_number() OVER (PARTITION BY pmid ORDER BY batch DESC, ordinal DESC) AS row_num
  FROM read_parquet('pubmed*.parquet')
) WHERE row_num = 1 AND op = 'upsert';
