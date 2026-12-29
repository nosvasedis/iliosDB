-- One active wholesale method for the whole business. Existing installations keep the Ilios Formula;
-- choosing the other method is a separate administrator action and never rewrites catalogue prices.
ALTER TABLE public.global_settings
  ADD COLUMN IF NOT EXISTS wholesale_pricing_method text NOT NULL DEFAULT 'ilios_formula';
ALTER TABLE public.global_settings DROP CONSTRAINT IF EXISTS global_settings_valid_wholesale_pricing_method;
ALTER TABLE public.global_settings ADD CONSTRAINT global_settings_valid_wholesale_pricing_method
  CHECK (wholesale_pricing_method IN ('ilios_formula', 'cost_multiplier'));

-- The legacy global_settings policy permits general settings writes, so the
-- method gets the same administrator guard as the pricing rules.
CREATE OR REPLACE FUNCTION public.guard_pricing_policy_edits_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    changed := NEW.pricing_rules <> '{}'::jsonb OR NEW.wholesale_pricing_method <> 'ilios_formula';
  ELSE
    changed := NEW.pricing_rules IS DISTINCT FROM OLD.pricing_rules
      OR NEW.wholesale_pricing_method IS DISTINCT FROM OLD.wholesale_pricing_method;
  END IF;
  IF changed AND current_user NOT IN ('postgres','service_role') THEN
    IF auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND is_approved
    ) THEN RAISE EXCEPTION 'Μόνο ο διαχειριστής μπορεί να αλλάξει τις παραμέτρους τιμολόγησης.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_pricing_policy_edits_v1 ON public.global_settings;
CREATE TRIGGER guard_pricing_policy_edits_v1 BEFORE INSERT OR UPDATE OF pricing_rules, wholesale_pricing_method ON public.global_settings
FOR EACH ROW EXECUTE FUNCTION public.guard_pricing_policy_edits_v1();
REVOKE ALL ON FUNCTION public.guard_pricing_policy_edits_v1() FROM PUBLIC, anon, authenticated;
