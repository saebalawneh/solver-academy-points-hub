ALTER TABLE public.point_transactions
ADD COLUMN approved_by_profile_id uuid
REFERENCES public.profiles (id)
ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.enforce_transaction_review_admin_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
  actor_display_name text;
  actor_is_admin boolean;
BEGIN
  IF COALESCE(auth.role() = 'service_role', false) THEN
    RETURN NEW;
  END IF;

  actor_is_admin := COALESCE(public.is_admin(), false);

  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated actor is required for transaction changes.'
      USING ERRCODE = '42501';
  END IF;

  SELECT profile.display_name
  INTO actor_display_name
  FROM public.profiles AS profile
  WHERE profile.id = actor_id;

  IF TG_OP = 'INSERT' THEN
    IF NOT actor_is_admin AND (
      NEW.review_status IS DISTINCT FROM 'clear'
      OR NEW.review_reason IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Only administrators may set transaction review state.'
        USING ERRCODE = '42501';
    END IF;

    NEW.created_by := actor_id;
    NEW.approved_by_profile_id := NULL;
    IF lower(COALESCE(NEW.approval_status, '')) = 'approved' THEN
      IF actor_display_name IS NULL
        OR NEW.approved_by IS DISTINCT FROM actor_display_name THEN
        RAISE EXCEPTION 'Approval attribution must match the authenticated actor.'
          USING ERRCODE = '42501';
      END IF;
      NEW.approved_by_profile_id := actor_id;
    ELSIF NEW.approved_by IS NOT NULL THEN
      RAISE EXCEPTION 'Approval attribution is only valid for approved transactions.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT actor_is_admin AND (
      NEW.member_id IS DISTINCT FROM OLD.member_id
      OR NEW.review_status IS DISTINCT FROM OLD.review_status
      OR NEW.review_reason IS DISTINCT FROM OLD.review_reason
    ) THEN
      RAISE EXCEPTION 'Only administrators may change transaction identity or review status.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Transaction creator attribution cannot be changed.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.approved_by_profile_id IS DISTINCT FROM OLD.approved_by_profile_id THEN
      RAISE EXCEPTION 'Approval actor attribution cannot be changed directly.'
        USING ERRCODE = '42501';
    END IF;

    IF lower(COALESCE(NEW.approval_status, '')) = 'approved' THEN
      IF (
        NEW.approved_by IS DISTINCT FROM OLD.approved_by
        OR lower(COALESCE(OLD.approval_status, '')) <> 'approved'
      ) AND (
        actor_display_name IS NULL
        OR NEW.approved_by IS DISTINCT FROM actor_display_name
      ) THEN
        RAISE EXCEPTION 'Approval attribution must match the authenticated actor.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
        OR lower(COALESCE(OLD.approval_status, '')) <> 'approved' THEN
        NEW.approved_by_profile_id := actor_id;
      END IF;
    ELSIF NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
      IF NEW.approved_by IS NOT NULL THEN
        RAISE EXCEPTION 'Approval attribution must be cleared when approval is revoked.'
          USING ERRCODE = '42501';
      END IF;
      NEW.approved_by_profile_id := NULL;
    ELSIF lower(COALESCE(OLD.approval_status, '')) = 'approved' THEN
      NEW.approved_by := NULL;
      NEW.approved_by_profile_id := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER point_transactions_admin_review_insert
BEFORE INSERT
ON public.point_transactions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_transaction_review_admin_changes();

CREATE TRIGGER point_transactions_admin_review_update
BEFORE UPDATE
ON public.point_transactions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_transaction_review_admin_changes();
