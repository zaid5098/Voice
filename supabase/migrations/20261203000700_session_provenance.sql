BEGIN;
-- Upgrading an observed row would expose its existing outcome and child records.
CREATE FUNCTION app_private.preserve_session_source() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.data_source <> NEW.data_source AND NEW.data_source='provider_verified' THEN
    RAISE EXCEPTION 'Session source conflict requires trusted reconciliation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.preserve_session_source() FROM PUBLIC;
CREATE TRIGGER protect_session_source BEFORE UPDATE OF data_source ON public.sessions
FOR EACH ROW EXECUTE FUNCTION app_private.preserve_session_source();
COMMIT;
