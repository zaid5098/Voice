BEGIN;
ALTER TABLE public.businesses ADD COLUMN voice_personality text NOT NULL DEFAULT 'Warm, cheerful and professional'
  CHECK (voice_personality IN ('Warm, cheerful and professional','Bubbly and playful','Calm and patient'));

CREATE TABLE public.workflow_operations (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  actor uuid NOT NULL REFERENCES auth.users(id),
  request jsonb NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','failed','uncertain')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Serialize all agent changes for a business, including initial creates.
CREATE UNIQUE INDEX one_workflow_operation ON public.workflow_operations(business_id)
  WHERE state IN ('pending','uncertain');
CREATE TABLE public.mock_workflows (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  environment text NOT NULL CHECK (environment IN ('demo','production')),
  workflow_uuid uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  version_number integer NOT NULL DEFAULT 1,
  version_status text NOT NULL DEFAULT 'draft',
  definition jsonb NOT NULL
);

ALTER TABLE public.workflow_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_workflows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workflow_operations,public.mock_workflows FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.workflow_operations,public.mock_workflows TO service_role;
GRANT USAGE ON SEQUENCE public.mock_workflows_id_seq TO service_role;

CREATE FUNCTION public.begin_workflow_operation(actor_id uuid, command jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  target uuid := (command->>'business')::uuid;
  key uuid := (command->>'key')::uuid;
  action text := command->>'action';
  business public.businesses;
  profile public.business_profiles;
  agent public.agents;
  existing public.workflow_operations;
BEGIN
  IF NOT EXISTS (SELECT FROM public.agency_roles WHERE user_id=actor_id AND role='admin') THEN
    RAISE insufficient_privilege USING MESSAGE='Agency administrator required';
  END IF;
  SELECT * INTO STRICT business FROM public.businesses WHERE id=target FOR UPDATE;
  SELECT * INTO existing FROM public.workflow_operations WHERE id=key;
  IF FOUND THEN
    IF existing.actor<>actor_id OR existing.request<>command THEN RAISE EXCEPTION 'Operation key already used'; END IF;
    RETURN jsonb_build_object('state',existing.state,'result',existing.result);
  END IF;
  IF EXISTS (SELECT FROM public.workflow_operations WHERE business_id=target AND state IN ('pending','uncertain')) THEN
    RAISE EXCEPTION 'Another operation needs completion or reconciliation';
  END IF;
  SELECT * INTO STRICT profile FROM public.business_profiles WHERE business_id=target ORDER BY revision DESC LIMIT 1;
  IF profile.status<>'reviewed' THEN RAISE EXCEPTION 'Review the latest business profile first'; END IF;
  IF action IN ('duplicate','update','refresh','publish') THEN
    SELECT * INTO STRICT agent FROM public.agents WHERE id=(command->>'agent')::uuid AND business_id=target
      AND environment=command->>'environment' AND provider=command->>'provider' AND provider_account_ref=command->>'account';
    IF action IN ('update','publish') AND EXISTS (SELECT FROM public.demo_links WHERE agent_id=agent.id) THEN
      RAISE EXCEPTION 'Duplicate this linked workflow before changing it';
    END IF;
  END IF;
  IF action='link' AND EXISTS (SELECT FROM public.agents WHERE provider=command->>'provider'
    AND provider_account_ref=command->>'account' AND provider_agent_ref=command->>'workflow') THEN
    RAISE EXCEPTION 'Workflow already mapped';
  END IF;
  INSERT INTO public.workflow_operations(id,business_id,actor,request) VALUES(key,target,actor_id,command);
  RETURN jsonb_build_object('state','reserved','profile',profile.id,'personality',business.voice_personality,
    'facts',jsonb_build_object('name',business.name,'timezone',profile.timezone,'services',profile.services,
      'faq',profile.faq,'business_hours',profile.business_hours),'workflow',agent.provider_agent_ref,
    'uuid',agent.provider_workflow_uuid,'settings',agent.model_config);
END;
$$;

CREATE FUNCTION public.finish_workflow_operation(op uuid, profile_id_arg uuid, confirmed jsonb, prompt text, settings jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  item public.workflow_operations;
  agent_id uuid;
  published text;
  outcome jsonb;
BEGIN
  SELECT * INTO STRICT item FROM public.workflow_operations WHERE id=op AND state='pending' FOR UPDATE;
  IF confirmed->>'version_status'='published' THEN published:=confirmed->>'version_number'; END IF;
  IF item.request->>'action' IN ('create','duplicate','link') THEN
    INSERT INTO public.agents(business_id,profile_id,environment,provider,provider_account_ref,provider_agent_ref,
      provider_workflow_uuid,provider_published_revision,instructions,model_config)
    VALUES(item.business_id,profile_id_arg,item.request->>'environment',item.request->>'provider',item.request->>'account',confirmed->>'id',
      (confirmed->>'workflow_uuid')::uuid,published,prompt,settings) RETURNING id INTO agent_id;
  ELSE
    agent_id:=(item.request->>'agent')::uuid;
    UPDATE public.agents SET provider_published_revision=coalesce(published,provider_published_revision),
      profile_id=CASE WHEN item.request->>'action'='update' THEN profile_id_arg ELSE profile_id END,
      instructions=CASE WHEN item.request->>'action'='update' THEN prompt ELSE instructions END,
      model_config=settings,revision=revision+1
    WHERE id=agent_id AND business_id=item.business_id AND provider=item.request->>'provider' AND provider_account_ref=item.request->>'account'
      AND provider_agent_ref=confirmed->>'id' AND provider_workflow_uuid=(confirmed->>'workflow_uuid')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Workflow mapping changed'; END IF;
  END IF;
  IF item.request->>'action' IN ('create','duplicate','update') THEN
    UPDATE public.businesses SET voice_personality=settings->>'personality' WHERE id=item.business_id;
  END IF;
  outcome:=jsonb_build_object('agent',agent_id,'workflow',confirmed->>'id','version',confirmed->>'version_number','status',confirmed->>'version_status');
  UPDATE public.workflow_operations SET state='done',result=outcome WHERE id=op;
  RETURN outcome;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_workflow_operation(uuid,jsonb),public.finish_workflow_operation(uuid,uuid,jsonb,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_workflow_operation(uuid,jsonb),public.finish_workflow_operation(uuid,uuid,jsonb,text,jsonb)
  TO service_role;
COMMIT;
