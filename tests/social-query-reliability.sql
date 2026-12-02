-- Run only in disposable PostgreSQL. All fixture writes are rolled back.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL ROLE service_role;
DO $$
DECLARE
    a uuid;
    b uuid;
    c uuid;
    d uuid;
    page uuid := gen_random_uuid();
    other_page uuid := gen_random_uuid();
    nonce uuid := gen_random_uuid();
    r jsonb;
    s jsonb;
    mid bigint;
    cursor_id bigint;
    initial_seen timestamptz;
    n integer;
    sig text;
BEGIN
    INSERT INTO public.bytequest_firebase_profiles (user_id, project_id, firebase_uid, email)
    SELECT 'fixture:' || x, 'fixture', x, x || '@example.invalid'
    FROM unnest(ARRAY['a','b','c','d']) AS x;
    INSERT INTO public.bytequest_social_profiles (owner_id, username, display_name)
    VALUES ('fixture:a','fixture_a','A') RETURNING public_id INTO a;
    INSERT INTO public.bytequest_social_profiles (owner_id, username, display_name)
    VALUES ('fixture:b','fixture_b','B') RETURNING public_id INTO b;
    INSERT INTO public.bytequest_social_profiles (owner_id, username, display_name)
    VALUES ('fixture:c','fixture_c','C') RETURNING public_id INTO c;
    INSERT INTO public.bytequest_social_profiles (owner_id, username, display_name)
    VALUES ('fixture:d','fixture_d','D') RETURNING public_id INTO d;
    INSERT INTO public.bytequest_follows (follower, following)
    VALUES (a,b),(b,a),(a,c),(d,b);

    -- All RPCs and the composite helper must work with actual service-role ACLs.
    FOREACH sig IN ARRAY ARRAY[
        'bytequest_chat(text,text,jsonb)',
        'bytequest_update_presence(text,uuid,bigint,boolean,integer)',
        'bytequest_presence_status(text,text)',
        'bytequest_read_presence(text,text)',
        'bytequest_update_presence_live(text,uuid,bigint,boolean,integer)',
        'bytequest_live_events_read(text,bigint)',
        'bytequest_profile_summary_json(public.bytequest_social_profiles,text)'
    ] LOOP
        ASSERT has_function_privilege('service_role','public.' || sig,'EXECUTE');
        ASSERT NOT has_function_privilege('anon','public.' || sig,'EXECUTE');
        ASSERT NOT has_function_privilege('authenticated','public.' || sig,'EXECUTE');
    END LOOP;
    ASSERT NOT has_table_privilege('anon','public.bytequest_chat_messages','SELECT');
    ASSERT NOT has_table_privilege('authenticated','public.bytequest_presence_sessions','SELECT');

    ASSERT jsonb_array_length(public.bytequest_chat('fixture:a','chat-list')->'users') = 1;
    r := public.bytequest_chat('fixture:a','chat-send',
        jsonb_build_object('target',b,'nonce',nonce,'body','hello'));
    mid := (r->'message'->>'id')::bigint;
    s := public.bytequest_chat('fixture:a','chat-send',
        jsonb_build_object('target',b,'nonce',nonce,'body','hello'));
    ASSERT s = r, 'Exact replay';
    ASSERT (SELECT count(*) FROM public.bytequest_chat_messages WHERE sender=a) = 1;
    ASSERT (SELECT count(*) FROM public.bytequest_live_events WHERE message_id=mid) = 1;
    BEGIN
        PERFORM public.bytequest_chat('fixture:a','chat-send',jsonb_build_object('target',b,'nonce',nonce,'body','different'));
        RAISE EXCEPTION 'Changed retry accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.bytequest_chat('fixture:a','chat-send',jsonb_build_object('target',b,'nonce',gen_random_uuid(),'body',null));
        RAISE EXCEPTION 'Null message accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.bytequest_chat('fixture:a','chat-send',jsonb_build_object('target',c,'nonce',gen_random_uuid(),'body','denied'));
        RAISE EXCEPTION 'One-way send accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.bytequest_chat('fixture:d','chat-thread',jsonb_build_object('target',a));
        RAISE EXCEPTION 'Outsider transcript accepted';
    EXCEPTION WHEN no_data_found THEN NULL;
    END;
    BEGIN
        PERFORM public.bytequest_chat('fixture:a','chat-send',jsonb_build_object('target',b,'nonce',gen_random_uuid(),'body','too soon'));
        RAISE EXCEPTION 'Throttle bypassed';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE 'Please slow%';
    END;
    r := public.bytequest_live_events_read('fixture:b',0);
    ASSERT jsonb_array_length(r->'events') = 1 AND (r->>'unread')::integer = 1;
    ASSERT jsonb_array_length(public.bytequest_live_events_read('fixture:c',0)->'events') = 0;
    -- Even a mismatched event record cannot leak a message to an outsider.
    INSERT INTO public.bytequest_live_events(owner_id,actor,kind,message_id)
    VALUES ('fixture:c',a,'message',mid);
    r := public.bytequest_live_events_read('fixture:c',0);
    ASSERT r->'events' = '[]'::jsonb AND (r->>'cursor')::bigint > 0;
    PERFORM public.bytequest_chat('fixture:b','chat-read',jsonb_build_object('target',a,'through',mid));
    ASSERT (public.bytequest_live_events_read('fixture:b',0)->>'unread')::integer = 0;

    -- Populate a thread with bounded, timestamped fixture rows; check both directions.
    INSERT INTO public.bytequest_chat_messages(sender,recipient,client_nonce,body,created_at)
    SELECT b,a,gen_random_uuid(),'page-' || g.i,clock_timestamp()-interval '5 minutes'
    FROM generate_series(1,110) AS g(i);
    cursor_id := mid;
    FOREACH n IN ARRAY ARRAY[50,50,10] LOOP
        r := public.bytequest_chat('fixture:a','chat-thread',jsonb_build_object('target',b,'after',cursor_id));
        ASSERT jsonb_array_length(r->'messages') = n;
        ASSERT (r->'messages'->0->>'id')::bigint > cursor_id;
        cursor_id := (r->'messages'->(n-1)->>'id')::bigint;
    END LOOP;
    r := public.bytequest_chat('fixture:a','chat-thread',jsonb_build_object('target',b));
    ASSERT jsonb_array_length(r->'messages') = 50;
    s := public.bytequest_chat('fixture:a','chat-thread',jsonb_build_object('target',b,'before',r->'messages'->0->>'id'));
    ASSERT jsonb_array_length(s->'messages') = 50;
    ASSERT (s->'messages'->49->>'id')::bigint < (r->'messages'->0->>'id')::bigint;
    BEGIN
        PERFORM public.bytequest_chat('fixture:b','chat-send',jsonb_build_object('target',a,'nonce',gen_random_uuid(),'body','rolling limit'));
        RAISE EXCEPTION 'Sliding limit bypassed';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'Please slow%';
    END;

    -- Multi-page ordering, explicit null rejection, archived last-seen and privacy.
    PERFORM public.bytequest_update_presence('fixture:a',page,1,true,0);
    ASSERT (public.bytequest_presence_status('fixture:a','fixture:b')->>'online')::boolean;
    PERFORM public.bytequest_update_presence('fixture:a',page,3,false,0);
    PERFORM public.bytequest_update_presence('fixture:a',page,2,true,0);
    ASSERT NOT (public.bytequest_presence_status('fixture:a','fixture:b')->>'online')::boolean;
    PERFORM public.bytequest_update_presence('fixture:a',other_page,1,true,0);
    ASSERT (public.bytequest_presence_status('fixture:a','fixture:b')->>'online')::boolean;
    BEGIN
        PERFORM public.bytequest_update_presence('fixture:a',page,4,NULL,0);
        RAISE EXCEPTION 'Null active accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.bytequest_update_presence('fixture:a','00000000-0000-0000-0000-000000000000',4,true,0);
        RAISE EXCEPTION 'Reserved page accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    UPDATE public.bytequest_presence_sessions
    SET updated_at = clock_timestamp() - interval '2 days',
        last_active_at = clock_timestamp() - interval '2 days'
    WHERE owner_id='fixture:a';
    initial_seen := (SELECT max(last_active_at) FROM public.bytequest_presence_sessions WHERE owner_id='fixture:a');
    PERFORM public.bytequest_update_presence('fixture:a',gen_random_uuid(),1,false,30000);
    r := public.bytequest_presence_status('fixture:a','fixture:b');
    ASSERT NOT (r->>'online')::boolean;
    ASSERT (r->>'lastSeen')::timestamptz = initial_seen;
    ASSERT (SELECT count(*) FROM public.bytequest_presence_sessions WHERE owner_id='fixture:a') = 2;
    UPDATE public.bytequest_social_profiles SET show_presence=false WHERE owner_id='fixture:a';
    ASSERT public.bytequest_presence_status('fixture:a','fixture:b') = '{"visible":false}'::jsonb;
    ASSERT public.bytequest_presence_status('fixture:a',NULL) = '{"visible":false}'::jsonb;
    ASSERT (public.bytequest_presence_status('fixture:a','fixture:a')->>'visible')::boolean;
    UPDATE public.bytequest_social_profiles SET show_presence=true WHERE owner_id='fixture:a';

    -- One arrival for online followers, none for offline follower d, no duplicates.
    PERFORM public.bytequest_update_presence('fixture:a',gen_random_uuid(),1,true,0);
    PERFORM public.bytequest_update_presence_live('fixture:b',gen_random_uuid(),1,true,0);
    PERFORM public.bytequest_update_presence_live('fixture:b',gen_random_uuid(),1,true,0);
    ASSERT (SELECT count(*) FROM public.bytequest_live_events WHERE owner_id='fixture:a' AND kind='friend_online') = 1;
    ASSERT (SELECT count(*) FROM public.bytequest_live_events WHERE owner_id='fixture:d' AND kind='friend_online') = 0;
    r := public.bytequest_live_events_read('fixture:a',0);
    ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'events') AS e WHERE e->>'kind'='friend_online');
    UPDATE public.bytequest_social_profiles SET discoverable=false WHERE owner_id='fixture:b';
    r := public.bytequest_chat('fixture:a','chat-list');
    ASSERT r->'users'->0->>'display_name' = 'Unavailable profile';
    ASSERT NOT (r->'users'->0->>'canMessage')::boolean;
    ASSERT r->'users'->0->>'username' IS NULL;
    r := public.bytequest_live_events_read('fixture:a',0);
    ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'events') AS e WHERE e->>'kind'='friend_online');
END;
$$;
ROLLBACK;
SELECT 'PASS: actual service-role SQL, privacy, retry, rate limit, pagination, presence, archive and notifications' AS verification;
