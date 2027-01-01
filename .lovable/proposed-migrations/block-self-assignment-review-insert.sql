CREATE OR REPLACE FUNCTION public.guard_event_assignment_protected_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
  v_end_date date;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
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

CREATE TRIGGER guard_event_assignment_insert_review
BEFORE INSERT ON public.calendar_event_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_event_assignment_protected_fields();
