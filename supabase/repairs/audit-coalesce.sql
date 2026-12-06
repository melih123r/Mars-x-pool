-- Fix SQL special-form qualification without changing privileges or stored events.
DO $repair$
DECLARE
  definition text;
BEGIN
  SELECT pg_get_functiondef('marsx.append_audit_event(text,text,text,text,text,jsonb)'::regprocedure) INTO definition;
  IF (length(definition) - length(replace(definition, 'pg_catalog.coalesce(', ''))) / length('pg_catalog.coalesce(') <> 2 THEN
    RAISE EXCEPTION 'Unexpected audit function definition; inspect before repair';
  END IF;
  EXECUTE replace(definition, 'pg_catalog.coalesce(', 'coalesce(');
END
$repair$;
