const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Storage Setup ────────────────────────────────────────────────────────────
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, JSON.stringify([]));

function loadUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); }
  catch { return []; }
}
function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

// ─── Multer (in-memory audio upload) ─────────────────────────────────────────
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Voice Feature Extraction ─────────────────────────────────────────────────
/**
 * Parse raw PCM samples from a WAV buffer.
 * Handles 8-bit, 16-bit, 24-bit, 32-bit PCM and 32-bit IEEE float.
 */
function parsePCMFromWAV(buffer) {
  // Minimal WAV parser
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  // Verify RIFF header
  const riff = String.fromCharCode(...buffer.slice(0, 4));
  const wave = String.fromCharCode(...buffer.slice(8, 12));
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Not a valid WAV file');
  }

  let offset = 12;
  let audioFormat = 1, numChannels = 1, sampleRate = 44100, bitsPerSample = 16;
  let dataOffset = -1, dataSize = 0;

  while (offset < buffer.length - 8) {
    const chunkId = String.fromCharCode(...buffer.slice(offset, offset + 4));
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ') {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize;
    if (chunkSize % 2 !== 0) offset++; // word-align
  }

  if (dataOffset < 0) throw new Error('No data chunk found in WAV');

  const samples = [];
  const bytesPerSample = bitsPerSample / 8;
  const totalSamples = Math.floor(dataSize / (bytesPerSample * numChannels));

  for (let i = 0; i < totalSamples; i++) {
    let sample = 0;
    const pos = dataOffset + i * bytesPerSample * numChannels;
    if (audioFormat === 3) {
      // IEEE float
      sample = view.getFloat32(pos, true);
    } else if (bitsPerSample === 8) {
      sample = (view.getUint8(pos) - 128) / 128.0;
    } else if (bitsPerSample === 16) {
      sample = view.getInt16(pos, true) / 32768.0;
    } else if (bitsPerSample === 24) {
      const lo = view.getUint8(pos);
      const mi = view.getUint8(pos + 1);
      const hi = view.getInt8(pos + 2);
      sample = ((hi << 16) | (mi << 8) | lo) / 8388608.0;
    } else if (bitsPerSample === 32) {
      sample = view.getInt32(pos, true) / 2147483648.0;
    }
    samples.push(sample);
  }

  return { samples, sampleRate, numChannels };
}

/**
 * Compute DFT magnitude for a single frequency bin.
 */
function dftBin(samples, freq, sampleRate) {
  let re = 0, im = 0;
  const N = samples.length;
  const w = (2 * Math.PI * freq) / sampleRate;
  for (let n = 0; n < N; n++) {
    re += samples[n] * Math.cos(w * n);
    im -= samples[n] * Math.sin(w * n);
  }
  return Math.sqrt(re * re + im * im) / N;
}

/**
 * Extract an "Ultra-Mode" feature vector (~200 dimensions).
 * - DC offset removal
 * - 128 Mel-scale spectral bands
 * - 32 temporal energy segments
 * - 32 Delta energy features
 * - 16 Zero-crossing segments
 */
function extractFeatures(audioBuffer) {
  let samples, sampleRate;

  try {
    const parsed = parsePCMFromWAV(audioBuffer);
    samples = parsed.samples;
    sampleRate = parsed.sampleRate;
  } catch (e) {
    sampleRate = 44100;
    samples = [];
    for (let i = 0; i < audioBuffer.length - 1; i += 2) {
      const val = audioBuffer.readInt16LE(i);
      samples.push(val / 32768.0);
    }
  }

  if (samples.length === 0) throw new Error('No audio samples extracted');

  // DC Offset Removal (Vocal Centering)
  const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
  let proc = samples.map(v => v - mean);

  // High Resolution Downsampling
  const maxSamples = 24000;
  if (proc.length > maxSamples) {
    const step = proc.length / maxSamples;
    proc = Array.from({ length: maxSamples }, (_, i) => proc[Math.floor(i * step)]);
  }

  // 1. Frequency (128 bands, Mel-scale log-spacing)
  const numBands = 128;
  const freqFeatures = [];
  const minFreq = 80, maxFreq = Math.min(8000, sampleRate / 2);
  const logMin = Math.log(minFreq), logMax = Math.log(maxFreq);

  for (let b = 0; b < numBands; b++) {
    const freq = Math.exp(logMin + (b / (numBands - 1)) * (logMax - logMin));
    freqFeatures.push(dftBin(proc, freq, sampleRate));
  }

  // 2. Temporal energy (32 segments)
  const numSegs = 32;
  const segLen = Math.floor(proc.length / numSegs);
  const tempEnergies = [];
  for (let s = 0; s < numSegs; s++) {
    let energy = 0;
    for (let i = s * segLen; i < (s + 1) * segLen; i++) {
      energy += proc[i] * proc[i];
    }
    tempEnergies.push(Math.sqrt(energy / segLen) || 0.0001);
  }

  // 3. Delta Energy
  const deltaEnergies = [];
  for (let i = 1; i < tempEnergies.length; i++) {
    deltaEnergies.push(tempEnergies[i] - tempEnergies[i - 1]);
  }
  deltaEnergies.push(0);

  // 4. Zero-crossing rate (16 segments)
  const numZcrSegs = 16;
  const zcrLen = Math.floor(proc.length / numZcrSegs);
  const zcrFeatures = [];
  for (let s = 0; s < numZcrSegs; s++) {
    let zcr = 0;
    for (let i = s * zcrLen + 1; i < (s + 1) * zcrLen; i++) {
      if ((proc[i] >= 0) !== (proc[i - 1] >= 0)) zcr++;
    }
    zcrFeatures.push(zcr / zcrLen);
  }

  const raw = [...freqFeatures, ...tempEnergies, ...zcrFeatures, ...deltaEnergies];

  // L2 normalize
  const norm = Math.sqrt(raw.reduce((s, v) => s + v * v, 0)) || 1;
  return raw.map(v => v / norm);
}

/**
 * Robust cosine similarity.
 */
function cosineSimilarity(a, b) {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

const THRESHOLD = 98; // "Increase everything to 100" -> Ultra strict

// ─── API Routes ───────────────────────────────────────────────────────────────

// GET /api/users — list all enrolled users
app.get('/api/users', (req, res) => {
  const users = loadUsers();
  res.json(users.map(u => ({ name: u.name, note: u.note, enrolledAt: u.enrolledAt })));
});

// POST /api/enroll — enroll a new person
app.post('/api/enroll', upload.single('audio'), (req, res) => {
  try {
    const name = (req.body.name || '').trim();
    const note = (req.body.note || '').trim();
    console.log(`[Enroll] Name: "${name}", Note: "${note}", File: ${req.file ? req.file.originalname : 'MISSING'}`);
    if (!name) return res.status(400).json({ error: 'Name is required' });
    if (!req.file) return res.status(400).json({ error: 'Audio file is required' });

    const features = extractFeatures(req.file.buffer);
    const users = loadUsers();

    // Check if name already exists
    const existing = users.findIndex(u => u.name.toLowerCase() === name.toLowerCase());
    if (existing >= 0) {
      // Update existing
      users[existing].features = features;
      users[existing].note = note;
      users[existing].enrolledAt = new Date().toISOString();
    } else {
      users.push({ name, note, features, enrolledAt: new Date().toISOString() });
    }

    saveUsers(users);
    res.json({ success: true, message: `Your Voice Is Enrolled Sucessfully` });
  } catch (err) {
    console.error('Enroll error:', err);
    res.status(500).json({ error: err.message || 'Failed to process audio' });
  }
});

// POST /api/identify — identify a person by voice
app.post('/api/identify', upload.single('audio'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Audio file is required' });

    const users = loadUsers();
    if (users.length === 0) return res.json({ identified: false, message: 'No users enrolled yet' });

    const probeFeatures = extractFeatures(req.file.buffer);

    let bestMatch = null;
    let bestScore = -1;
    const allScores = [];

    for (const user of users) {
      const sim = cosineSimilarity(probeFeatures, user.features);
      const score = Math.round(sim * 100);
      allScores.push({ name: user.name, score });
      if (score > bestScore) {
        bestScore = score;
        bestMatch = user;
      }
    }

    // Sort scores descending for display
    allScores.sort((a, b) => b.score - a.score);

    if (bestScore >= THRESHOLD) {
      console.log(`[Identify] User "${bestMatch.name}" identified with note: "${bestMatch.note || 'NO NOTE'}"`);
      res.json({
        identified: true,
        name: bestMatch.name,
        note: bestMatch.note,
        score: bestScore,
        threshold: THRESHOLD,
        allScores
      });
    } else {
      res.json({
        identified: false,
        bestScore,
        threshold: THRESHOLD,
        message: 'Voice not recognized — score below threshold',
        allScores
      });
    }
  } catch (err) {
    console.error('Identify error:', err);
    res.status(500).json({ error: err.message || 'Failed to process audio' });
  }
});

// DELETE /api/users — delete all users
app.delete('/api/users', (req, res) => {
  saveUsers([]);
  res.json({ success: true, message: 'All voice profiles deleted' });
});

// DELETE /api/users/:name — delete a user
app.delete('/api/users/:name', (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const users = loadUsers();
  const idx = users.findIndex(u => u.name.toLowerCase() === name.toLowerCase());
  if (idx < 0) return res.status(404).json({ error: 'User not found' });
  users.splice(idx, 1);
  saveUsers(users);
  res.json({ success: true, message: `${name} deleted` });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║       🔐 Voice Encryption Bot            ║');
  console.log(`  ║   Running at http://localhost:${PORT}      ║`);
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
  console.log('  Press Ctrl+C to stop the server');
  console.log('');
});
