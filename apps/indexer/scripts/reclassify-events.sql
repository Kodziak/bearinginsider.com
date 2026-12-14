-- Reclassify stored product_events after the incidents rework. NOT run by the web app; the web
-- app already applies the same rules at read time (packages/core readCategory and
-- isUnreliableStored), so running this is optional cleanup. Review, then run in one transaction.

begin;

-- 1. Rule-found "incidents" become "detected" (only source = 'curated' rows are incidents).
--    Expected on prod 2026-12-07: 35 rows (32 nav-drop, 3 apy-drop).
update product_events set category = 'detected'
 where category = 'incident' and source <> 'curated';

-- 2. First readings of control fields (previous value null) were never changes.
--    Expected: 71 rows (18 on Dec 6, 53 on Dec 7), all contract-facts.
delete from product_events
 where kind = 'control-change' and source = 'contract-facts'
   and (details->>'from') is null;

-- 3. APY drops written before the 3-snapshot confirmation rule (no confirmedSnapshots).
--    Expected: 3 rows on accountable-602061589 (2) and accountable-609151158 (1).
delete from product_events
 where kind = 'apy-drop' and not (details ? 'confirmedSnapshots');

commit;

-- Check afterwards:
--   select category, count(*) from product_events group by 1;
