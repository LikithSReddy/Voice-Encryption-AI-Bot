# Voice Encryption Bot 🔐

A biometric voice identification system that recognizes people by their **unique voice + spoken passphrase**. No text input needed — just speak!

## Features
- 🎙️ Voice enrollment with spoken passphrase
- 🔍 Voice identification with match score display
- 👥 User management (list & delete)
- 📊 Real-time waveform visualization
- 🌐 Single server — frontend + backend on one port

## Quick Start

### Requirements
- [Node.js](https://nodejs.org/) v16 or higher

### Run Locally (Windows PowerShell / Git Bash / macOS / Linux)

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start

# 3. Open in browser
# → http://localhost:3000
```

### GitHub Codespaces
1. Open the repo in a Codespace
2. Run `npm install && npm start`
3. Click **Open in Browser** when port 3000 is forwarded

## How It Works

1. **Add Person & Voice** — Enter your name, record yourself saying your passphrase
2. **Find Who Are You** — Record yourself saying the same passphrase; the system identifies you
3. **Manage Users** — View and delete enrolled voice profiles

### Voice Matching
- Extracts a 60-dimensional voice fingerprint (frequency bands + temporal energy + zero-crossing rate)
- Compares using cosine similarity
- Shows a **match score out of 100**
- Threshold: **70/100** — must match to be identified

## Project Structure

```
Voice Encryption Bot/
├── server.js          # Express server + voice processing API
├── package.json
├── public/
│   ├── index.html     # Single-page frontend
│   ├── style.css      # Dark glassmorphism theme
│   └── app.js         # Client-side logic
└── data/
    └── users.json     # Enrolled voice profiles (auto-created)
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/enroll` | Enroll a new person |
| `POST` | `/api/identify` | Identify by voice |
| `GET` | `/api/users` | List all users |
| `DELETE` | `/api/users/:name` | Delete a user |
