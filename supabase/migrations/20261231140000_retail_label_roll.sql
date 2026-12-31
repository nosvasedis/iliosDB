-- Which roll is in the retail printer: 1 is the old one with its tail on the left, 2 the new one with its tail on the
-- right. One value for the whole business, because every device prints on the same printer.
ALTER TABLE public.global_settings
  ADD COLUMN IF NOT EXISTS retail_label_roll smallint NOT NULL DEFAULT 2;
ALTER TABLE public.global_settings DROP CONSTRAINT IF EXISTS global_settings_valid_retail_label_roll;
ALTER TABLE public.global_settings ADD CONSTRAINT global_settings_valid_retail_label_roll
  CHECK (retail_label_roll IN (1, 2));
