CREATE OR REPLACE FUNCTION public.guard_leave_request_protected_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'LEAVE_OWNER_IMMUTABLE';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  IF is_privileged AND OLD.user_id IS DISTINCT FROM auth.uid() AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RETURN NEW;
  END IF;
  IF NEW.unpaid_salary_deducted IS DISTINCT FROM OLD.unpaid_salary_deducted
     OR NEW.balance_deducted IS DISTINCT FROM OLD.balance_deducted
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Another admin/assistant must review this leave request';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_overtime_protected_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE is_privileged boolean;
BEGIN
  -- OT-3B-3-D3: approved and rejected rows are final and immutable for ALL callers,
  -- including Admin/Assistant, SECURITY DEFINER, and service-role callers.
  IF OLD.status IN ('approved','rejected') AND (
       NEW.status           IS DISTINCT FROM OLD.status
    OR NEW.user_id          IS DISTINCT FROM OLD.user_id
    OR NEW.start_at         IS DISTINCT FROM OLD.start_at
    OR NEW.end_at           IS DISTINCT FROM OLD.end_at
    OR NEW.minutes          IS DISTINCT FROM OLD.minutes
    OR NEW.rate_per_minute  IS DISTINCT FROM OLD.rate_per_minute
    OR NEW.amount           IS DISTINCT FROM OLD.amount
    OR NEW.reviewed_by      IS DISTINCT FROM OLD.reviewed_by
    OR NEW.reviewed_at      IS DISTINCT FROM OLD.reviewed_at
  ) THEN
    IF OLD.status = 'approved' THEN
      RAISE EXCEPTION 'OT_APPROVED_IMMUTABLE';
    ELSE
      RAISE EXCEPTION 'OT_REJECTED_IMMUTABLE';
    END IF;
  END IF;

  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin','assistant')) INTO is_privileged;
  IF is_privileged AND OLD.user_id IS DISTINCT FROM auth.uid() AND NEW.user_id IS DISTINCT FROM auth.uid() THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.minutes IS DISTINCT FROM OLD.minutes
     OR NEW.rate_per_minute IS DISTINCT FROM OLD.rate_per_minute THEN
    RAISE EXCEPTION 'Only admin/assistant can change overtime review or financial fields';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.compute_attendance_late_minutes_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile record;
  v_day_name text;
  v_expected text;
  v_expected_min integer;
  v_checkin_min integer;
  v_raw_late integer;
  v_day jsonb;
  v_morning_half boolean;
  v_grace constant integer := 5;
BEGIN
  -- A manager's own attendance uses the same server clock as staff attendance.
  IF auth.uid() IS NOT NULL AND NEW.user_id = auth.uid() THEN
    NEW.date := (now() AT TIME ZONE 'Asia/Yangon')::date;
  END IF;
  IF auth.uid() IS NOT NULL AND (NEW.user_id = auth.uid()
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin','assistant'))) THEN
    NEW.check_in_time := now();
  END IF;

  IF NEW.check_in_time IS NULL THEN
    NEW.late_minutes := 0;
    NEW.early_minutes := 0;
    NEW.deduction_applied := false;
    RETURN NEW;
  END IF;

  SELECT work_day, check_in_time, work_schedule
    INTO v_profile
    FROM public.profiles
   WHERE id = NEW.user_id;

  IF NOT FOUND THEN
    NEW.late_minutes := 0;
    NEW.early_minutes := 0;
    NEW.deduction_applied := false;
    RETURN NEW;
  END IF;

  v_day_name := to_char(COALESCE(NEW.date, (NEW.check_in_time AT TIME ZONE 'Asia/Yangon')::date), 'FMDay');
  v_day := v_profile.work_schedule -> v_day_name;

  IF v_day IS NOT NULL THEN
    IF COALESCE((v_day ->> 'active')::boolean, true) = false THEN
      NEW.late_minutes := 0;
      NEW.early_minutes := 0;
      NEW.deduction_applied := false;
      RETURN NEW;
    END IF;
    v_expected := NULLIF(v_day ->> 'check_in', '');
  ELSIF v_profile.work_day = v_day_name AND v_profile.check_in_time IS NOT NULL THEN
    v_expected := left(v_profile.check_in_time::text, 5);
  END IF;

  IF v_expected IS NULL THEN
    SELECT value INTO v_expected FROM public.app_settings WHERE key = 'start_time';
  END IF;
  v_expected := COALESCE(NULLIF(v_expected, ''), '09:00');

  SELECT EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.user_id = NEW.user_id
      AND lr.date = COALESCE(NEW.date, (NEW.check_in_time AT TIME ZONE 'Asia/Yangon')::date)
      AND lr.type = 'half_leave'
      AND lr.half_period = 'morning'
      AND lr.status <> 'rejected'
  ) INTO v_morning_half;

  IF v_morning_half THEN
    v_expected := '12:00';
  END IF;

  v_expected_min := split_part(v_expected, ':', 1)::integer * 60
                  + split_part(v_expected, ':', 2)::integer;
  v_checkin_min := extract(hour from (NEW.check_in_time AT TIME ZONE 'Asia/Yangon'))::integer * 60
                 + extract(minute from (NEW.check_in_time AT TIME ZONE 'Asia/Yangon'))::integer;
  v_raw_late := GREATEST(0, v_checkin_min - v_expected_min);

  NEW.late_minutes := GREATEST(0, v_raw_late - v_grace);

  NEW.early_minutes := 0;
  NEW.deduction_applied := false;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_task_protected_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.submission_status = 'approved' AND NEW.submission_status = 'approved'
     AND (NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.auto_approved IS DISTINCT FROM OLD.auto_approved) THEN
    RAISE EXCEPTION 'APPROVAL_HISTORY_IMMUTABLE';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  IF is_privileged THEN
    RETURN NEW;
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
     OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.auto_approved IS DISTINCT FROM OLD.auto_approved
     OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
     OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
     OR NEW.due_date IS DISTINCT FROM OLD.due_date THEN
    RAISE EXCEPTION 'Only admin/assistant can change task review fields';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('approved','rejected') THEN
    RAISE EXCEPTION 'Only admin/assistant can approve or reject a task';
  END IF;
  -- C-6.1: no backward regression out of a submitted state by the assignee.
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND OLD.submission_status = 'submitted'
     AND NEW.submission_status IN ('not_started','not_submitted','in_progress','overdue') THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: a submitted task cannot be moved back';
  END IF;
  -- C-6: block acknowledge/submit once the deadline date has passed (Asia/Yangon, date-only).
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('in_progress','submitted')
     AND NEW.due_date IS NOT NULL
     AND NEW.due_date < (now() AT TIME ZONE 'Asia/Yangon')::date THEN
    RAISE EXCEPTION 'DEADLINE_PASSED: Deadline exceeded; this task can no longer be updated';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_event_assignment_protected_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
  v_end_date date;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.submission_status = 'approved' AND NEW.submission_status = 'approved'
     AND (NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.auto_approved IS DISTINCT FROM OLD.auto_approved) THEN
    RAISE EXCEPTION 'APPROVAL_HISTORY_IMMUTABLE';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  -- New self assignments must start unreviewed; UPDATE protections below stay intact.
  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id = auth.uid() AND (
      NEW.submission_status NOT IN ('not_started', 'not_submitted')
      OR NEW.submitted_at IS NOT NULL
      OR NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL
      OR NEW.rejected_by IS NOT NULL OR NEW.rejected_at IS NOT NULL
      OR NULLIF(NEW.rejection_reason, '') IS NOT NULL
      OR COALESCE(NEW.auto_approved, false)
    ) THEN
      RAISE EXCEPTION 'SELF_REVIEW_FORBIDDEN: self assignments must start unreviewed';
    END IF;
    RETURN NEW;
  END IF;
  IF is_privileged AND OLD.user_id IS DISTINCT FROM auth.uid() AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RETURN NEW;
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
     OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.auto_approved IS DISTINCT FROM OLD.auto_approved
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.event_id IS DISTINCT FROM OLD.event_id THEN
    RAISE EXCEPTION 'Only another admin/assistant can change assignment review fields';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('approved','rejected') THEN
    RAISE EXCEPTION 'Only another admin/assistant can approve or reject an assignment';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND OLD.submission_status = 'submitted'
     AND NEW.submission_status IN ('not_started','not_submitted','in_progress','overdue') THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: a submitted assignment cannot be moved back';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('in_progress','submitted') THEN
    SELECT ce.end_date INTO v_end_date FROM public.calendar_events ce WHERE ce.id = NEW.event_id;
    IF v_end_date IS NOT NULL AND v_end_date < (now() AT TIME ZONE 'Asia/Yangon')::date THEN
      RAISE EXCEPTION 'DEADLINE_PASSED: Deadline exceeded; this task can no longer be updated';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_manual_deduction_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_current_period date;
  v_balance numeric;
BEGIN
  v_current_period := make_date(
    CASE WHEN extract(month FROM CURRENT_DATE)::int >= 6 THEN extract(year FROM CURRENT_DATE)::int ELSE extract(year FROM CURRENT_DATE)::int - 1 END,
    6, 1
  );

  IF TG_OP = 'INSERT' THEN
    IF NEW.days <= 0 THEN RAISE EXCEPTION 'DEDUCTION_MUST_BE_POSITIVE'; END IF;
    INSERT INTO public.leave_balances (user_id, balance, period_start)
    VALUES (NEW.user_id, 10, v_current_period)
    ON CONFLICT (user_id) DO NOTHING;

    UPDATE public.leave_balances
    SET balance = balance - NEW.days,
        updated_at = now()
    WHERE user_id = NEW.user_id AND balance >= NEW.days
    RETURNING balance INTO v_balance;
    IF NOT FOUND THEN RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE'; END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.leave_balances
    SET balance = balance + OLD.days,
        updated_at = now()
    WHERE user_id = OLD.user_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$function$;

-- Keep the one BEFORE trigger that persists balance_deducted; remove duplicate executions.
DROP TRIGGER leave_requests_balance_trigger ON public.leave_requests;
DROP TRIGGER trg_apply_leave_balance ON public.leave_requests;
DROP TRIGGER trg_apply_leave_balance_change ON public.leave_requests;

CREATE OR REPLACE FUNCTION public.guard_event_creator()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid();
    ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'EVENT_CREATOR_IMMUTABLE';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_event_creator BEFORE INSERT OR UPDATE ON public.calendar_events
FOR EACH ROW EXECUTE FUNCTION public.guard_event_creator();

CREATE OR REPLACE FUNCTION public.guard_task_creation_time()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN NEW.created_at := now();
    ELSIF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'TASK_CREATION_TIME_IMMUTABLE';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_task_creation_time BEFORE INSERT OR UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_task_creation_time();

ALTER POLICY yearly_bonus_progress_select ON public.yearly_bonus_progress
USING (user_id = auth.uid());
ALTER POLICY "Read own salary or admin or it manager" ON public.salaries
USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

CREATE OR REPLACE FUNCTION public.guard_notification_delivery_results()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.sent_at IS NOT NULL
       OR NEW.sent_count <> 0 OR NEW.failed_count <> 0 OR NEW.last_error IS NOT NULL THEN
      RAISE EXCEPTION 'DELIVERY_RESULTS_SERVER_ONLY';
    END IF;
  ELSE
    IF NEW.sent_at IS DISTINCT FROM OLD.sent_at
       OR NEW.sent_count IS DISTINCT FROM OLD.sent_count
       OR NEW.failed_count IS DISTINCT FROM OLD.failed_count
       OR NEW.last_error IS DISTINCT FROM OLD.last_error
       OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'failed' AND NEW.status = 'draft')) THEN
      RAISE EXCEPTION 'DELIVERY_RESULTS_SERVER_ONLY';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_notification_delivery_results BEFORE INSERT OR UPDATE ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.guard_notification_delivery_results();

-- Existing orphan tokens remain unreadable to the sender; future deletions cascade.
ALTER TABLE public.fcm_tokens ADD CONSTRAINT fcm_tokens_profile_fk
FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE NOT VALID;
