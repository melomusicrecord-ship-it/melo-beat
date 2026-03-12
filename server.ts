import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import Database from "better-sqlite3";
import { createClient } from '@supabase/supabase-js';

const db = new Database("melobeats.db");

// Supabase Setup
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

// Initialize SQLite Database (Local Fallback)
db.exec(`
  CREATE TABLE IF NOT EXISTS beats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    genre TEXT NOT NULL,
    bpm INTEGER,
    description TEXT,
    image_url TEXT,
    audio_url TEXT,
    download_url TEXT,
    tags TEXT,
    plays INTEGER DEFAULT 0,
    price REAL DEFAULT 0,
    producer TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS newsletter (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_password', 'admin123');
`);

// Migration: Add producer column if it doesn't exist
try {
  db.exec("ALTER TABLE beats ADD COLUMN producer TEXT;");
} catch (e) {
  // Column might already exist, ignore error
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.post("/api/auth/login", async (req, res) => {
    const { password } = req.body;
    if (supabase) {
      // For Supabase, we'll use a 'settings' table too
      const { data, error } = await supabase.from('settings').select('value').eq('key', 'admin_password').single();
      if (error || !data) {
        // Fallback if table doesn't exist or key missing
        return res.json({ success: password === 'admin123' });
      }
      return res.json({ success: data.value === password });
    }
    const row = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
    res.json({ success: row?.value === password });
  });

  app.post("/api/settings/password", async (req, res) => {
    const { newPassword } = req.body;
    if (supabase) {
      const { error } = await supabase.from('settings').upsert({ key: 'admin_password', value: newPassword });
      if (error) return res.status(500).json(error);
      return res.json({ success: true });
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password', ?)").run(newPassword);
    res.json({ success: true });
  });

  app.get("/api/beats", async (req, res) => {
    const { genre, search } = req.query;

    if (supabase) {
      let query = supabase.from('beats').select('*');
      if (genre) query = query.eq('genre', genre);
      if (search) query = query.or(`title.ilike.%${search}%,tags.ilike.%${search}%`);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) return res.status(500).json(error);
      return res.json(data);
    }

    let query = "SELECT * FROM beats";
    const params = [];
    if (genre || search) {
      query += " WHERE";
      const conditions = [];
      if (genre) {
        conditions.push(" genre = ?");
        params.push(genre);
      }
      if (search) {
        conditions.push(" (title LIKE ? OR tags LIKE ?)");
        params.push(`%${search}%`, `%${search}%`);
      }
      query += conditions.join(" AND");
    }
    query += " ORDER BY created_at DESC";
    const beats = db.prepare(query).all(...params);
    res.json(beats);
  });

  app.get("/api/beats/popular", async (req, res) => {
    if (supabase) {
      const { data, error } = await supabase.from('beats').select('*').order('plays', { ascending: false }).limit(10);
      if (error) return res.status(500).json(error);
      return res.json(data);
    }
    const beats = db.prepare("SELECT * FROM beats ORDER BY plays DESC LIMIT 10").all();
    res.json(beats);
  });

  app.post("/api/beats", async (req, res) => {
    const { title, genre, bpm, description, image_url, audio_url, download_url, tags, price, producer } = req.body;
    
    if (supabase) {
      const { data, error } = await supabase.from('beats').insert([{ title, genre, bpm, description, image_url, audio_url, download_url, tags, price, producer }]).select();
      if (error) return res.status(500).json({ message: error.message, details: error.details });
      if (!data || data.length === 0) return res.status(500).json({ message: "Nenhum dado retornado após inserção." });
      return res.json(data[0]);
    }

    const stmt = db.prepare(`
      INSERT INTO beats (title, genre, bpm, description, image_url, audio_url, download_url, tags, price, producer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(title, genre, bpm, description, image_url, audio_url, download_url, tags, price || 0, producer || '');
    res.json({ id: info.lastInsertRowid });
  });

  app.put("/api/beats/:id", async (req, res) => {
    const { id } = req.params;
    const { title, genre, bpm, description, image_url, audio_url, download_url, tags, price, producer } = req.body;
    
    if (supabase) {
      const { error } = await supabase.from('beats').update({ title, genre, bpm, description, image_url, audio_url, download_url, tags, price, producer }).eq('id', id);
      if (error) return res.status(500).json({ message: error.message, details: error.details });
      return res.json({ success: true });
    }

    const stmt = db.prepare(`
      UPDATE beats SET title = ?, genre = ?, bpm = ?, description = ?, image_url = ?, audio_url = ?, download_url = ?, tags = ?, price = ?, producer = ?
      WHERE id = ?
    `);
    stmt.run(title, genre, bpm, description, image_url, audio_url, download_url, tags, price || 0, producer || '', id);
    res.json({ success: true });
  });

  app.delete("/api/beats/:id", async (req, res) => {
    const { id } = req.params;
    if (supabase) {
      const { error } = await supabase.from('beats').delete().eq('id', id);
      if (error) return res.status(500).json({ message: error.message, details: error.details });
      return res.json({ success: true });
    }
    db.prepare("DELETE FROM beats WHERE id = ?").run(id);
    res.json({ success: true });
  });

  app.post("/api/beats/:id/play", async (req, res) => {
    const { id } = req.params;
    if (supabase) {
      // Supabase doesn't have an easy "increment" without RPC, so we fetch and update or use RPC
      // For simplicity, let's assume we have an RPC function 'increment_plays'
      const { error } = await supabase.rpc('increment_plays', { beat_id: id });
      if (error) {
        // Fallback: fetch and update
        const { data } = await supabase.from('beats').select('plays').eq('id', id).single();
        if (data) await supabase.from('beats').update({ plays: (data.plays || 0) + 1 }).eq('id', id);
      }
      return res.json({ success: true });
    }
    db.prepare("UPDATE beats SET plays = plays + 1 WHERE id = ?").run(id);
    res.json({ success: true });
  });

  app.get("/api/stats", async (req, res) => {
    if (supabase) {
      const { data: beats } = await supabase.from('beats').select('plays');
      const totalBeats = beats?.length || 0;
      const totalPlays = beats?.reduce((acc, b) => acc + (b.plays || 0), 0) || 0;
      const { data: mostPlayed } = await supabase.from('beats').select('*').order('plays', { ascending: false }).limit(5);
      return res.json({ totalBeats, totalPlays, mostPlayed });
    }
    const totalBeats = db.prepare("SELECT COUNT(*) as count FROM beats").get().count;
    const totalPlays = db.prepare("SELECT SUM(plays) as sum FROM beats").get().sum || 0;
    const mostPlayed = db.prepare("SELECT * FROM beats ORDER BY plays DESC LIMIT 5").all();
    res.json({ totalBeats, totalPlays, mostPlayed });
  });

  app.post("/api/newsletter/subscribe", async (req, res) => {
    const { email } = req.body;
    if (!email || !email.includes("@")) {
      return res.status(400).json({ message: "E-mail inválido" });
    }

    try {
      if (supabase) {
        const { error } = await supabase.from('newsletter').insert([{ email }]);
        if (error) {
          if (error.code === '23505') return res.status(400).json({ message: "Este e-mail já está subscrito" });
          return res.status(500).json(error);
        }
        return res.json({ success: true });
      }

      const stmt = db.prepare("INSERT INTO newsletter (email) VALUES (?)");
      stmt.run(email);
      res.json({ success: true });
    } catch (e: any) {
      if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(400).json({ message: "Este e-mail já está subscrito" });
      }
      res.status(500).json({ message: "Erro ao subscrever" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
