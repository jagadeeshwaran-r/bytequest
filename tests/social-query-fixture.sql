-- Minimal disposable PostgreSQL fixture schema for the real historical
-- presence/chat DDL and the forward migration. Never run in production.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA public TO service_role;
CREATE TABLE public.bytequest_firebase_profiles (
    user_id text PRIMARY KEY,
    project_id text NOT NULL,
    firebase_uid text NOT NULL,
    email text NOT NULL
);
CREATE TABLE public.bytequest_social_profiles (
    owner_id text PRIMARY KEY REFERENCES public.bytequest_firebase_profiles(user_id) ON DELETE CASCADE,
    public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE,
    display_name text NOT NULL,
    avatar_url text NOT NULL DEFAULT '',
    avatar_path text NOT NULL DEFAULT '',
    discoverable boolean NOT NULL DEFAULT true,
    show_presence boolean NOT NULL DEFAULT true
);
CREATE TABLE public.bytequest_follows (
    follower uuid REFERENCES public.bytequest_social_profiles(public_id) ON DELETE CASCADE,
    following uuid REFERENCES public.bytequest_social_profiles(public_id) ON DELETE CASCADE,
    PRIMARY KEY (follower, following),
    CHECK (follower <> following)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.bytequest_firebase_profiles, public.bytequest_social_profiles,
    public.bytequest_follows TO service_role;
