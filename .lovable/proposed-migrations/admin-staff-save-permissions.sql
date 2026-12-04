-- PROPOSED ONLY — NOT APPLIED. Awaiting explicit approval.
-- Narrow Admin Staff Setup save fix. Does not insert, update, or delete existing rows.

-- Admin-only financial settings. Attendance settings remain in the existing
-- update_staff_attendance_settings RPC shared by Admin and Assistant Admin.
CREATE OR REPLACE FUNCTION public.update_staff_financial_settings(
  p_staff_id uuid,
  p_base_salary integer,
  p_late_deduction_per_minute integer,
  p_early_deduction_per_minute integer,
  p_partial_leave_deduction_per_minute integer,
  p_overtime_rate_per_minute integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_updated_count integer;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only Admin can update staff financial settings';
  END IF;

  IF p_base_salary IS NULL OR p_base_salary < 0
     OR p_late_deduction_per_minute IS NULL OR p_late_deduction_per_minute < 0
     OR p_early_deduction_per_minute IS NULL OR p_early_deduction_per_minute < 0
     OR p_partial_leave_deduction_per_minute IS NULL OR p_partial_leave_deduction_per_minute < 0
     OR p_overtime_rate_per_minute IS NULL OR p_overtime_rate_per_minute < 0 THEN
    RAISE EXCEPTION 'Financial settings must be non-negative integers';
  END IF;

  UPDATE public.profiles
  SET base_salary = p_base_salary,
      late_deduction_per_minute = p_late_deduction_per_minute,
      early_deduction_per_minute = p_early_deduction_per_minute,
      partial_leave_deduction_per_minute = p_partial_leave_deduction_per_minute,
      overtime_rate_per_minute = p_overtime_rate_per_minute
  WHERE id = p_staff_id
    AND role IN ('staff', 'assistant');

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count = 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_staff_financial_settings(uuid, integer, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_staff_financial_settings(uuid, integer, integer, integer, integer, integer) TO authenticated;

-- Close the exact Bonus Amount gap in the existing financial guard.
-- Admin may change it; Assistant Admin, Staff, and IT Manager cannot.
-- Server automation without auth.uid() retains its existing bypass.
CREATE OR REPLACE FUNCTION public.guard_profile_base_salary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) INTO is_admin;
  IF is_admin THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' AND (
       NEW.base_salary IS DISTINCT FROM OLD.base_salary
    OR NEW.bonus_amount IS DISTINCT FROM OLD.bonus_amount
    OR NEW.deduction_rate_per_minute IS DISTINCT FROM OLD.deduction_rate_per_minute
    OR NEW.late_deduction_per_minute IS DISTINCT FROM OLD.late_deduction_per_minute
    OR NEW.early_deduction_per_minute IS DISTINCT FROM OLD.early_deduction_per_minute
    OR NEW.partial_leave_deduction_per_minute IS DISTINCT FROM OLD.partial_leave_deduction_per_minute
    OR NEW.overtime_rate_per_minute IS DISTINCT FROM OLD.overtime_rate_per_minute
  ) THEN
    RAISE EXCEPTION 'Only admin can change financial fields on profiles';
  END IF;
  RETURN NEW;
END;
$function$;
