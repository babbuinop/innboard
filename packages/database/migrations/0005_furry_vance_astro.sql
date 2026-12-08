-- Hand-edited after generation: Drizzle rebuilt `devices` to add the check, and the copy read a `label`
-- column the old table does not have. An additive column is enough, and avoids the DROP TABLE the
-- 0003 note warns about. (Checked by src/upgrade.test.ts.)
ALTER TABLE `devices` ADD `label` text CONSTRAINT "devices_label_check" CHECK("label" is null or length("label") between 1 and 40);
