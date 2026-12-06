-- Emergency rollback only: restores the prior known-broken expression.
DO $repair$
DECLARE
  definition text;
BEGIN
  SELECT pg_get_functiondef('marsx.append_audit_event(text,text,text,text,text,jsonb)'::regprocedure) INTO definition;
  IF (length(definition) - length(replace(definition, 'coalesce(', ''))) / length('coalesce(') <> 2 THEN
    RAISE EXCEPTION 'Unexpected audit function definition; inspect before repair';
  END IF;
  EXECUTE replace(definition, 'coalesce(', 'pg_catalog.coalesce(');
END
$repair$;
