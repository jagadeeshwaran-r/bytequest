-- ProSolver: forward-only, data-preserving chat/presence query refinement.
-- Apply after existing social/live/workbench migrations. Review and test first.
-- API argument names, return shapes, 30s idle lease and 60s arrival suppression
-- intentionally remain compatible with deployed clients.
BEGIN;

CREATE INDEX IF NOT EXISTS bytequest_live_events_actor_idx
    ON public.bytequest_live_events (actor);
CREATE INDEX IF NOT EXISTS bytequest_live_events_message_idx
    ON public.bytequest_live_events (message_id);
CREATE INDEX IF NOT EXISTS bytequest_chat_sender_created_idx
    ON public.bytequest_chat_messages (sender, created_at DESC);
CREATE INDEX IF NOT EXISTS bytequest_live_events_owner_created_idx
    ON public.bytequest_live_events (owner_id, created_at);

-- Only the verified service API may supply owner identities.
CREATE OR REPLACE FUNCTION public.bytequest_update_presence(
    owner_id text, page_id uuid, new_sequence bigint,
    is_active boolean, idle_ms integer
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    at_time timestamptz;
    reported_active_at timestamptz;
    effective_active boolean;
    sentinel constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
    IF owner_id IS NULL OR page_id IS NULL OR page_id = sentinel
       OR new_sequence IS NULL OR is_active IS NULL OR idle_ms IS NULL
       OR new_sequence NOT BETWEEN 1 AND 9007199254740991
       OR idle_ms NOT BETWEEN 0 AND 30000 THEN
        RAISE EXCEPTION 'Invalid presence update' USING ERRCODE = '22023';
    END IF;

    -- Same owner lock as the live wrapper; serialize direct and wrapped updates.
    PERFORM pg_advisory_xact_lock(hashtextextended('presence-live:' || owner_id, 0));
    at_time := clock_timestamp();
    effective_active := is_active AND idle_ms < 30000;
    reported_active_at := at_time - idle_ms * interval '1 millisecond';

    INSERT INTO public.bytequest_presence_sessions AS s (
        owner_id, page_id, sequence, active, last_active_at, updated_at
    )
    VALUES (
        bytequest_update_presence.owner_id, bytequest_update_presence.page_id,
        new_sequence, effective_active,
        CASE WHEN is_active THEN reported_active_at END, at_time
    )
    ON CONFLICT (owner_id, page_id) DO UPDATE
    SET sequence = excluded.sequence,
        active = excluded.active,
        last_active_at = CASE
            WHEN excluded.active OR (
                s.active AND s.last_active_at > at_time - interval '30 seconds'
            ) THEN greatest(s.last_active_at, reported_active_at)
            ELSE s.last_active_at
        END,
        updated_at = at_time
    WHERE s.sequence < excluded.sequence;

    -- Preserve last seen before pruning expired pages; sentinel never goes online.
    INSERT INTO public.bytequest_presence_sessions AS archived (
        owner_id, page_id, sequence, active, last_active_at, updated_at
    )
    SELECT bytequest_update_presence.owner_id, sentinel, 1, false,
           max(s.last_active_at), at_time
    FROM public.bytequest_presence_sessions AS s
    WHERE s.owner_id = bytequest_update_presence.owner_id
      AND s.page_id <> sentinel
      AND s.updated_at < at_time - interval '1 day'
    HAVING max(s.last_active_at) IS NOT NULL
    ON CONFLICT (owner_id, page_id) DO UPDATE
    SET active = false,
        last_active_at = greatest(archived.last_active_at, excluded.last_active_at),
        updated_at = at_time;

    DELETE FROM public.bytequest_presence_sessions AS s
    WHERE s.owner_id = bytequest_update_presence.owner_id
      AND s.page_id <> sentinel
      AND s.updated_at < at_time - interval '1 day';
END;
$$;

CREATE OR REPLACE FUNCTION public.bytequest_presence_status(owner_id text, viewer_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    profile public.bytequest_social_profiles;
    at_time timestamptz := clock_timestamp();
    last_active timestamptz;
    expires timestamptz;
BEGIN
    SELECT * INTO profile
    FROM public.bytequest_social_profiles AS p
    WHERE p.owner_id = bytequest_presence_status.owner_id;

    IF viewer_id IS NULL OR profile.owner_id IS NULL OR (
        profile.owner_id <> viewer_id
        AND (NOT profile.discoverable OR NOT profile.show_presence)
    ) THEN
        RETURN '{"visible":false}'::jsonb;
    END IF;

    SELECT max(s.last_active_at),
           max(s.last_active_at + interval '30 seconds') FILTER (
               WHERE s.active AND s.last_active_at > at_time - interval '30 seconds'
           )
    INTO last_active, expires
    FROM public.bytequest_presence_sessions AS s
    WHERE s.owner_id = bytequest_presence_status.owner_id;

    RETURN jsonb_build_object(
        'visible', true, 'online', expires IS NOT NULL,
        'lastSeen', last_active, 'expiresAt', expires, 'serverNow', at_time
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.bytequest_read_presence(viewer_id text, target text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    target_owner text;
BEGIN
    IF viewer_id IS NULL OR target IS NULL THEN
        RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
    END IF;
    SELECT p.owner_id INTO target_owner
    FROM public.bytequest_social_profiles AS p
    WHERE (p.username = lower(target) OR p.public_id::text = target)
      AND (p.discoverable OR p.owner_id = viewer_id);

    IF target_owner IS NULL THEN
        RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
    END IF;

    RETURN jsonb_build_object(
        'presence', public.bytequest_presence_status(target_owner, viewer_id)
    );
END;
$$;

-- Typed row helper avoids passing expanded CTE records to a composite parameter.
CREATE OR REPLACE FUNCTION public.bytequest_profile_summary_json(
    profile public.bytequest_social_profiles,
    fallback_name text DEFAULT 'Unavailable profile'
)
RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'public_id', profile.public_id,
        'username', CASE WHEN profile.discoverable THEN profile.username END,
        'display_name', CASE WHEN profile.discoverable THEN profile.display_name ELSE fallback_name END,
        'avatar_url', CASE WHEN profile.discoverable THEN profile.avatar_url ELSE '' END,
        'avatar_path', CASE WHEN profile.discoverable THEN profile.avatar_path ELSE '' END
    );
$$;

CREATE OR REPLACE FUNCTION public.bytequest_chat(
    owner_id text, action text, data jsonb DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    me public.bytequest_social_profiles;
    peer public.bytequest_social_profiles;
    item public.bytequest_chat_messages;
    lim public.bytequest_chat_limits;
    result jsonb;
    allowed boolean;
    target_id uuid;
    nonce_val uuid;
    trimmed_body text;
    after_cursor bigint;
    before_cursor bigint;
    through_cursor bigint;
    at_time timestamptz;
BEGIN
    IF action IS NULL OR action NOT IN ('chat-list', 'chat-send', 'chat-read', 'chat-thread')
       OR data IS NULL OR jsonb_typeof(data) <> 'object' THEN
        RAISE EXCEPTION 'Unknown chat operation or invalid payload' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO me
    FROM public.bytequest_social_profiles AS p
    WHERE p.owner_id = bytequest_chat.owner_id;

    IF me.owner_id IS NULL THEN
        RAISE EXCEPTION 'Create a profile to use friend chat' USING ERRCODE = '22023';
    END IF;

    IF action = 'chat-list' THEN
        -- Aggregate only this learner's messages, once, rather than scanning
        -- every profile with correlated message counts and history lookups.
        WITH mutual AS (
            SELECT a.following AS peer_id
            FROM public.bytequest_follows AS a
            JOIN public.bytequest_follows AS b
              ON b.follower = a.following AND b.following = a.follower
            WHERE a.follower = me.public_id
        ), messages AS (
            SELECT m.recipient AS peer_id, m.created_at, false AS unread
            FROM public.bytequest_chat_messages AS m
            WHERE m.sender = me.public_id
            UNION ALL
            SELECT m.sender, m.created_at, m.read_at IS NULL
            FROM public.bytequest_chat_messages AS m
            WHERE m.recipient = me.public_id
        ), stats AS (
            SELECT peer_id, count(*) FILTER (WHERE unread) AS unread_count,
                   max(created_at) AS last_message_at
            FROM messages GROUP BY peer_id
        ), partners AS (
            SELECT peer_id FROM mutual
            UNION
            SELECT peer_id FROM stats
        )
        SELECT jsonb_build_object('users', coalesce(
            jsonb_agg(
                public.bytequest_profile_summary_json(p) || jsonb_build_object(
                    'canMessage', mf.peer_id IS NOT NULL AND p.discoverable AND me.discoverable,
                    'unread', coalesce(s.unread_count, 0),
                    'lastMessageAt', s.last_message_at
                ) ORDER BY p.display_name, p.public_id
            ), '[]'::jsonb
        ))
        INTO result
        FROM partners AS k
        JOIN public.bytequest_social_profiles AS p ON p.public_id = k.peer_id
        LEFT JOIN mutual AS mf ON mf.peer_id = k.peer_id
        LEFT JOIN stats AS s ON s.peer_id = k.peer_id;

        RETURN result;
    END IF;

    -- Cast the input, not the indexed UUID column.
    BEGIN
        target_id := (data->>'target')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Friend not found' USING ERRCODE = 'P0002';
    END;
    SELECT * INTO peer
    FROM public.bytequest_social_profiles AS p
    WHERE p.public_id = target_id AND p.public_id <> me.public_id;
    IF peer.owner_id IS NULL THEN
        RAISE EXCEPTION 'Friend not found' USING ERRCODE = 'P0002';
    END IF;

    allowed := me.discoverable AND peer.discoverable AND EXISTS (
        SELECT 1 FROM public.bytequest_follows AS a
        JOIN public.bytequest_follows AS b
          ON b.follower = a.following AND b.following = a.follower
        WHERE a.follower = me.public_id AND a.following = peer.public_id
    );

    IF action = 'chat-send' THEN
        IF NOT allowed THEN
            RAISE EXCEPTION 'Messaging requires both profiles to follow each other and be discoverable'
                USING ERRCODE = '42501';
        END IF;
        trimmed_body := trim(data->>'body');
        nonce_val := (data->>'nonce')::uuid;
        IF trimmed_body IS NULL OR length(trimmed_body) NOT BETWEEN 1 AND 2000
           OR nonce_val IS NULL OR jsonb_typeof(data->'body') <> 'string' THEN
            RAISE EXCEPTION 'Write a message under 2,000 characters' USING ERRCODE = '22023';
        END IF;

        PERFORM pg_advisory_xact_lock(hashtextextended('chat:' || me.owner_id, 0));
        at_time := clock_timestamp();

        SELECT * INTO item
        FROM public.bytequest_chat_messages AS m
        WHERE m.sender = me.public_id AND m.client_nonce = nonce_val;
        IF FOUND THEN
            IF item.recipient <> peer.public_id OR item.body <> trimmed_body THEN
                RAISE EXCEPTION 'Message retry does not match its original content'
                    USING ERRCODE = '22023';
            END IF;
        ELSE
            SELECT * INTO lim
            FROM public.bytequest_chat_limits AS l WHERE l.owner_id = me.owner_id;

            -- Retain one-second throttle; use a true sliding 10-minute limit.
            -- At most 60 recent rows are needed to decide whether to reject.
            IF lim.last_sent > at_time - interval '1 second' OR (
                SELECT count(*) FROM (
                    SELECT 1 FROM public.bytequest_chat_messages AS m
                    WHERE m.sender = me.public_id
                      AND m.created_at > at_time - interval '10 minutes'
                    ORDER BY m.created_at DESC LIMIT 60
                ) AS recent
            ) >= 60 THEN
                RAISE EXCEPTION 'Please slow down before sending another message' USING ERRCODE = 'P0001';
            END IF;

            INSERT INTO public.bytequest_chat_limits (owner_id, last_sent, window_start, sent)
            VALUES (me.owner_id, at_time, at_time, 1)
            ON CONFLICT (owner_id) DO UPDATE SET
                last_sent = excluded.last_sent,
                window_start = CASE
                    WHEN bytequest_chat_limits.window_start <= at_time - interval '10 minutes'
                    THEN at_time ELSE bytequest_chat_limits.window_start END,
                sent = CASE
                    WHEN bytequest_chat_limits.window_start <= at_time - interval '10 minutes'
                    THEN 1 ELSE bytequest_chat_limits.sent + 1 END;

            INSERT INTO public.bytequest_chat_messages (sender, recipient, client_nonce, body, created_at)
            VALUES (me.public_id, peer.public_id, nonce_val, trimmed_body, at_time)
            RETURNING * INTO item;
            INSERT INTO public.bytequest_live_events (owner_id, actor, kind, message_id, created_at)
            VALUES (peer.owner_id, me.public_id, 'message', item.id, at_time);
        END IF;
        RETURN jsonb_build_object('message', jsonb_build_object(
            'id', item.id, 'body', item.body, 'created_at', item.created_at, 'isOwn', true
        ));
    END IF;

    IF action = 'chat-read' THEN
        through_cursor := (data->>'through')::bigint;
        IF through_cursor IS NULL OR through_cursor <= 0 THEN
            RAISE EXCEPTION 'Valid through message ID is required' USING ERRCODE = '22023';
        END IF;
        UPDATE public.bytequest_chat_messages AS m
        SET read_at = clock_timestamp()
        WHERE m.recipient = me.public_id AND m.sender = peer.public_id
          AND m.id <= through_cursor AND m.read_at IS NULL;
        RETURN '{"ok":true}'::jsonb;
    END IF;

    IF NOT allowed AND NOT EXISTS (
        SELECT 1 FROM public.bytequest_chat_messages AS m
        WHERE (m.sender = me.public_id AND m.recipient = peer.public_id)
           OR (m.recipient = me.public_id AND m.sender = peer.public_id)
    ) THEN
        RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
    END IF;

    after_cursor := coalesce((data->>'after')::bigint, 0);
    before_cursor := (data->>'before')::bigint;
    IF after_cursor < 0 OR before_cursor <= 0 THEN
        RAISE EXCEPTION 'Invalid message cursor' USING ERRCODE = '22023';
    END IF;

    -- Separate ordered branches let PostgreSQL use both thread indexes.
    IF after_cursor > 0 THEN
        WITH page AS (
            SELECT m.* FROM public.bytequest_chat_messages AS m
            WHERE ((m.sender = me.public_id AND m.recipient = peer.public_id)
                OR (m.recipient = me.public_id AND m.sender = peer.public_id))
              AND m.id > after_cursor AND (before_cursor IS NULL OR m.id < before_cursor)
            ORDER BY m.id ASC LIMIT 50
        )
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'body', p.body, 'created_at', p.created_at,
            'isOwn', p.sender = me.public_id, 'read', p.read_at IS NOT NULL
        ) ORDER BY p.id), '[]'::jsonb) INTO result FROM page AS p;
    ELSE
        WITH page AS (
            SELECT m.* FROM public.bytequest_chat_messages AS m
            WHERE ((m.sender = me.public_id AND m.recipient = peer.public_id)
                OR (m.recipient = me.public_id AND m.sender = peer.public_id))
              AND (before_cursor IS NULL OR m.id < before_cursor)
            ORDER BY m.id DESC LIMIT 50
        )
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'body', p.body, 'created_at', p.created_at,
            'isOwn', p.sender = me.public_id, 'read', p.read_at IS NOT NULL
        ) ORDER BY p.id), '[]'::jsonb) INTO result FROM page AS p;
    END IF;

    RETURN jsonb_build_object(
        'peer', public.bytequest_profile_summary_json(peer),
        'canMessage', allowed, 'messages', result
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.bytequest_update_presence_live(
    owner_id text, page_id uuid, new_sequence bigint, is_active boolean, idle_ms integer
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    actor public.bytequest_social_profiles;
    at_time timestamptz;
    was_online boolean;
    is_online boolean;
    previous_activity timestamptz;
    last_notice timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('presence-live:' || owner_id, 0));
    at_time := clock_timestamp();
    was_online := coalesce((public.bytequest_presence_status(owner_id, owner_id)->>'online')::boolean, false);

    SELECT max(s.last_active_at) INTO previous_activity
    FROM public.bytequest_presence_sessions AS s
    WHERE s.owner_id = bytequest_update_presence_live.owner_id;

    PERFORM public.bytequest_update_presence(owner_id, page_id, new_sequence, is_active, idle_ms);
    is_online := coalesce((public.bytequest_presence_status(owner_id, owner_id)->>'online')::boolean, false);

    IF was_online OR NOT is_online
       OR previous_activity > at_time - interval '1 minute' THEN
        RETURN;
    END IF;

    SELECT * INTO actor FROM public.bytequest_social_profiles AS p
    WHERE p.owner_id = bytequest_update_presence_live.owner_id
      AND p.discoverable AND p.show_presence;
    IF actor.owner_id IS NULL THEN RETURN; END IF;

    SELECT a.last_announced INTO last_notice
    FROM public.bytequest_online_announcements AS a WHERE a.owner_id = actor.owner_id;
    IF last_notice > at_time - interval '1 minute' THEN RETURN; END IF;

    INSERT INTO public.bytequest_online_announcements (owner_id, last_announced)
    VALUES (actor.owner_id, at_time)
    ON CONFLICT (owner_id) DO UPDATE SET last_announced = excluded.last_announced;

    -- Existing policy: only currently online followers receive arrival notices.
    INSERT INTO public.bytequest_live_events (owner_id, actor, kind, created_at)
    SELECT recipient.owner_id, actor.public_id, 'friend_online', at_time
    FROM public.bytequest_follows AS f
    JOIN public.bytequest_social_profiles AS recipient ON recipient.public_id = f.follower
    WHERE f.following = actor.public_id AND recipient.owner_id <> actor.owner_id
      AND coalesce((public.bytequest_presence_status(recipient.owner_id, recipient.owner_id)->>'online')::boolean, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.bytequest_live_events_read(
    owner_id text, after_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    me public.bytequest_social_profiles;
    cursor_id bigint;
    unread_total bigint;
    events_json jsonb;
    reader_online boolean;
    at_time timestamptz := clock_timestamp();
BEGIN
    IF after_id < 0 THEN
        RAISE EXCEPTION 'Invalid event cursor' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO me FROM public.bytequest_social_profiles AS p
    WHERE p.owner_id = bytequest_live_events_read.owner_id;

    SELECT count(*) INTO unread_total
    FROM public.bytequest_chat_messages AS m
    WHERE m.recipient = me.public_id AND m.read_at IS NULL;

    IF after_id IS NULL THEN
        DELETE FROM public.bytequest_live_events AS e
        WHERE e.owner_id = bytequest_live_events_read.owner_id
          AND e.created_at < at_time - interval '7 days';
        SELECT coalesce(max(e.id), 0) INTO cursor_id
        FROM public.bytequest_live_events AS e
        WHERE e.owner_id = bytequest_live_events_read.owner_id;
        RETURN jsonb_build_object('cursor', cursor_id, 'events', '[]'::jsonb, 'unread', unread_total);
    END IF;

    reader_online := coalesce((public.bytequest_presence_status(owner_id, owner_id)->>'online')::boolean, false);
    WITH pending AS MATERIALIZED (
        SELECT e.* FROM public.bytequest_live_events AS e
        WHERE e.owner_id = bytequest_live_events_read.owner_id AND e.id > after_id
        ORDER BY e.id LIMIT 100
    ), visible AS (
        SELECT e.id, e.kind, e.message_id,
               public.bytequest_profile_summary_json(p, 'A friend') AS actor,
               CASE WHEN e.kind = 'message' THEN left(m.body, 100) END AS preview
        FROM pending AS e
        JOIN public.bytequest_social_profiles AS p ON p.public_id = e.actor
        LEFT JOIN public.bytequest_chat_messages AS m
          ON m.id = e.message_id AND m.recipient = me.public_id AND m.sender = e.actor
        WHERE (e.kind = 'message' AND m.id IS NOT NULL)
           OR (
               reader_online AND e.kind = 'friend_online'
               AND e.created_at >= at_time - interval '1 minute'
               AND p.discoverable AND p.show_presence
               AND EXISTS (
                   SELECT 1 FROM public.bytequest_follows AS f
                   WHERE f.follower = me.public_id AND f.following = p.public_id
               )
               AND coalesce((public.bytequest_presence_status(p.owner_id, me.owner_id)->>'online')::boolean, false)
           )
    )
    SELECT coalesce((SELECT max(id) FROM pending), after_id),
           coalesce(jsonb_agg(jsonb_build_object(
               'id', v.id, 'kind', v.kind, 'actor', v.actor,
               'messageId', v.message_id, 'preview', v.preview
           ) ORDER BY v.id), '[]'::jsonb)
    INTO cursor_id, events_json FROM visible AS v;

    RETURN jsonb_build_object('cursor', cursor_id, 'events', events_json, 'unread', unread_total);
END;
$$;

-- Explicit grants also cover the new invoker helper.
REVOKE ALL ON FUNCTION
    public.bytequest_update_presence(text, uuid, bigint, boolean, integer),
    public.bytequest_presence_status(text, text),
    public.bytequest_read_presence(text, text),
    public.bytequest_profile_summary_json(public.bytequest_social_profiles, text),
    public.bytequest_chat(text, text, jsonb),
    public.bytequest_update_presence_live(text, uuid, bigint, boolean, integer),
    public.bytequest_live_events_read(text, bigint)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.bytequest_update_presence(text, uuid, bigint, boolean, integer),
    public.bytequest_presence_status(text, text),
    public.bytequest_read_presence(text, text),
    public.bytequest_profile_summary_json(public.bytequest_social_profiles, text),
    public.bytequest_chat(text, text, jsonb),
    public.bytequest_update_presence_live(text, uuid, bigint, boolean, integer),
    public.bytequest_live_events_read(text, bigint)
TO service_role;

COMMIT;
