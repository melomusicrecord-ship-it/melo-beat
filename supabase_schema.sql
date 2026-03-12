-- SQL Schema for Supabase
-- Execute this in your Supabase SQL Editor

CREATE TABLE IF NOT EXISTS beats (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  title TEXT NOT NULL,
  genre TEXT NOT NULL,
  bpm INTEGER,
  description TEXT,
  image_url TEXT,
  audio_url TEXT,
  download_url TEXT,
  tags TEXT,
  plays INTEGER DEFAULT 0,
  price NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE beats ENABLE ROW LEVEL SECURITY;

-- Create a policy that allows anyone to read beats
CREATE POLICY "Allow public read access" ON beats
  FOR SELECT USING (true);

-- Create a policy that allows authenticated users to insert/update/delete
-- (Note: You might want to restrict this to your specific user ID)
CREATE POLICY "Allow authenticated full access" ON beats
  FOR ALL USING (auth.role() = 'authenticated');

-- Function to increment plays (optional RPC)
CREATE OR REPLACE FUNCTION increment_plays(beat_id BIGINT)
RETURNS void AS $$
BEGIN
  UPDATE beats
  SET plays = plays + 1
  WHERE id = beat_id;
END;
$$ LANGUAGE plscripts;
-- Note: plscripts might not be available, standard plpgsql is better:
CREATE OR REPLACE FUNCTION increment_plays(beat_id BIGINT)
RETURNS void AS $$
BEGIN
  UPDATE beats
  SET plays = plays + 1
  WHERE id = beat_id;
END;
$$ LANGUAGE plpgsql;
