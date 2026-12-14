-- Run this in your Supabase SQL Editor to create the audits table safely.
CREATE TABLE IF NOT EXISTS public.audits (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now() NOT NULL,
  client text NOT NULL CHECK (char_length(client) <= 60),
  other_client text CHECK (char_length(other_client) <= 60),
  servers text NOT NULL CHECK (char_length(servers) <= 40),
  goals text[] NOT NULL DEFAULT '{}',
  contact_via text NOT NULL CHECK (contact_via IN ('email', 'phone')),
  email text CHECK (char_length(email) <= 254),
  phone text CHECK (char_length(phone) <= 40),
  website text CHECK (char_length(website) <= 200),
  marketing_opt_in boolean NOT NULL DEFAULT false,
  turnstile_token text NOT NULL
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;

-- Allow anonymous users to INSERT only (no SELECT, UPDATE, or DELETE)
CREATE POLICY "Allow anonymous audit inserts"
  ON public.audits
  FOR INSERT
  TO anon
  WITH CHECK (true);
