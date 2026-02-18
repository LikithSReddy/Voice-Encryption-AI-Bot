/* ─── Voice Encryption Bot — Frontend Logic ─────────────────────────────────── */

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
    enroll: { mediaRecorder: null, chunks: [], blob: null, recording: false, timerInterval: null, seconds: 0, analyser: null, animFrame: null },
    identify: { mediaRecorder: null, chunks: [], blob: null, recording: false, timerInterval: null, seconds: 0, analyser: null, animFrame: null }
};

let pendingDeleteName = null;

// ─── Screen Navigation ────────────────────────────────────────────────────────
function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(`screen-${name}`);
    if (target) target.classList.add('active');

    if (name === 'manage') loadUsers();

    // Reset forms when navigating away
    if (name !== 'add') resetRecorder('enroll');
    if (name !== 'identify') resetRecorder('identify');
}

// ─── Particle Background ──────────────────────────────────────────────────────
(function initParticles() {
    const canvas = document.getElementById('particles');
    const ctx = canvas.getContext('2d');
    let particles = [];
    let W, H;

    function resize() {
        W = canvas.width = window.innerWidth;
        H = canvas.height = window.innerHeight;
    }

    function createParticle() {
        return {
            x: Math.random() * W,
            y: Math.random() * H,
            r: Math.random() * 1.5 + 0.3,
            vx: (Math.random() - 0.5) * 0.3,
            vy: (Math.random() - 0.5) * 0.3,
            alpha: Math.random() * 0.5 + 0.1
        };
    }

    function init() {
        resize();
        particles = Array.from({ length: 80 }, createParticle);
    }

    function draw() {
        ctx.clearRect(0, 0, W, H);
        particles.forEach(p => {
            p.x += p.vx;
            p.y += p.vy;
            if (p.x < 0) p.x = W;
            if (p.x > W) p.x = 0;
            if (p.y < 0) p.y = H;
            if (p.y > H) p.y = 0;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(167, 139, 250, ${p.alpha})`;
            ctx.fill();
        });
        requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize);
    init();
    draw();
})();

// ─── Recording ────────────────────────────────────────────────────────────────
async function toggleRecord(mode) {
    const s = state[mode];
    if (s.recording) {
        stopRecording(mode);
    } else {
        await startRecording(mode);
    }
}

async function startRecording(mode) {
    const s = state[mode];
    try {
        const result = document.getElementById(`${mode === 'enroll' ? 'enroll' : 'identify'}-result`);
        if (result) result.style.display = 'none';

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

        // Set up analyser for waveform visualization
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        s.analyser = analyser;

        s.chunks = [];
        s.mediaRecorder = new MediaRecorder(stream, { mimeType: getSupportedMimeType() });
        s.mediaRecorder.ondataavailable = e => { if (e.data.size > 0) s.chunks.push(e.data); };
        s.mediaRecorder.onstop = () => { onRecordingStop(mode, stream, audioCtx); };
        s.mediaRecorder.start(100);
        s.recording = true;
        s.seconds = 0;

        // UI
        const btn = document.getElementById(`${mode}-record-btn`);
        btn.classList.add('recording');
        btn.innerHTML = '<span class="record-dot"></span> Stop Recording';

        const idle = document.getElementById(`${mode}-idle`);
        const waveBars = document.getElementById(`${mode}-wave-bars`);
        idle.style.opacity = '0';
        waveBars.classList.add('active');

        document.getElementById(`${mode}-audio-preview`).style.display = 'none';

        // Timer
        s.timerInterval = setInterval(() => {
            s.seconds++;
            document.getElementById(`${mode}-timer`).textContent = formatTime(s.seconds);
            if (s.seconds >= 10) stopRecording(mode);
        }, 1000);

        animateWave(mode);

    } catch (err) {
        showResult(mode === 'enroll' ? 'enroll-result' : 'identify-result',
            'error', 'Microphone Error', err.message || 'Could not access microphone.');
    }
}

function stopRecording(mode) {
    const s = state[mode];
    if (!s.recording) return;
    s.recording = false;
    if (s.mediaRecorder && s.mediaRecorder.state !== 'inactive') s.mediaRecorder.stop();
    clearInterval(s.timerInterval);
    cancelAnimationFrame(s.animFrame);

    const btn = document.getElementById(`${mode}-record-btn`);
    btn.classList.remove('recording');
    btn.innerHTML = '<span class="record-dot"></span> Record Again';

    const waveBars = document.getElementById(`${mode}-wave-bars`);
    waveBars.classList.remove('active');
    waveBars.querySelectorAll('span').forEach(b => b.style.height = '4px');

    const idle = document.getElementById(`${mode}-idle`);
    idle.style.opacity = '1';
}

function onRecordingStop(mode, stream, audioCtx) {
    const s = state[mode];
    stream.getTracks().forEach(t => t.stop());
    try { audioCtx.close(); } catch { }

    const mimeType = getSupportedMimeType();
    s.blob = new Blob(s.chunks, { type: mimeType });

    const audioEl = document.getElementById(`${mode}-audio`);
    audioEl.src = URL.createObjectURL(s.blob);
    document.getElementById(`${mode}-audio-preview`).style.display = 'block';

    const submitBtn = document.getElementById(`${mode}-submit-btn`);
    if (mode === 'enroll') {
        const name = document.getElementById('enroll-name').value.trim();
        submitBtn.disabled = !name;
    } else {
        submitBtn.disabled = false;
    }
}

function animateWave(mode) {
    const s = state[mode];
    const bars = document.getElementById(`${mode}-wave-bars`).querySelectorAll('span');
    const dataArray = new Uint8Array(s.analyser ? s.analyser.frequencyBinCount : 32);

    function frame() {
        if (!s.recording) return;
        if (s.analyser) {
            s.analyser.getByteFrequencyData(dataArray);
            bars.forEach((bar, i) => {
                const idx = Math.floor(i * dataArray.length / bars.length);
                const val = dataArray[idx] / 255;
                bar.style.height = `${Math.max(4, val * 52)}px`;
            });
        }
        s.animFrame = requestAnimationFrame(frame);
    }
    frame();
}

function resetRecorder(mode) {
    const s = state[mode];
    if (s.recording) stopRecording(mode);
    s.blob = null;
    s.chunks = [];
    s.seconds = 0;

    const timer = document.getElementById(`${mode}-timer`);
    if (timer) timer.textContent = '00:00';

    const btn = document.getElementById(`${mode}-record-btn`);
    if (btn) { btn.classList.remove('recording'); btn.innerHTML = '<span class="record-dot"></span> Start Recording'; }

    const preview = document.getElementById(`${mode}-audio-preview`);
    if (preview) preview.style.display = 'none';

    const submitBtn = document.getElementById(`${mode}-submit-btn`);
    if (submitBtn) submitBtn.disabled = true;

    const idle = document.getElementById(`${mode}-idle`);
    if (idle) idle.style.opacity = '1';

    const waveBars = document.getElementById(`${mode}-wave-bars`);
    if (waveBars) { waveBars.classList.remove('active'); waveBars.querySelectorAll('span').forEach(b => b.style.height = '4px'); }
}

function getSupportedMimeType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4'];
    for (const t of types) { if (MediaRecorder.isTypeSupported(t)) return t; }
    return '';
}

function formatTime(s) {
    const m = Math.floor(s / 60).toString().padStart(2, '0');
    const sec = (s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
}

// ─── Enroll ───────────────────────────────────────────────────────────────────
document.getElementById('enroll-name').addEventListener('input', function () {
    const btn = document.getElementById('enroll-submit-btn');
    btn.disabled = !this.value.trim() || !state.enroll.blob;
});

async function submitEnroll() {
    const name = document.getElementById('enroll-name').value.trim();
    if (!name) { showResult('enroll-result', 'error', 'Missing Name', 'Please enter your name.'); return; }
    if (!state.enroll.blob) { showResult('enroll-result', 'error', 'No Recording', 'Please record your voice first.'); return; }

    const btn = document.getElementById('enroll-submit-btn');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner" style="width:18px;height:18px;border-width:2px;margin:0"></div> Enrolling...';

    try {
        const form = new FormData();
        form.append('name', name);
        form.append('note', document.getElementById('enroll-note').value.trim());
        form.append('audio', state.enroll.blob, 'voice.webm');

        const res = await fetch('/api/enroll', { method: 'POST', body: form });
        const data = await res.json();

        if (res.ok && data.success) {
            document.getElementById('enroll-name').value = '';
            document.getElementById('enroll-note').value = '';
            resetRecorder('enroll');

            let html = `
                <div class="result-title">✓ Your Voice Is Enrolled Sucessfully</div>
                <div style="margin-top: 20px; text-align: center;">
                    <button class="btn btn-ghost" onclick="confirmDelete('${escAttr(name)}')">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        Delete My Profile
                    </button>
                </div>`;

            showResult('enroll-result', 'success', null, null, html);
        } else {
            showResult('enroll-result', 'error', 'Enrollment Failed', data.error || 'Unknown error');
        }
    } catch (err) {
        showResult('enroll-result', 'error', 'Network Error', err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> Enroll Voice';
    }
}

// ─── Identify ─────────────────────────────────────────────────────────────────
async function submitIdentify() {
    if (!state.identify.blob) { showResult('identify-result', 'error', 'No Recording', 'Please record your voice first.'); return; }

    const btn = document.getElementById('identify-submit-btn');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner" style="width:18px;height:18px;border-width:2px;margin:0"></div> Identifying...';

    try {
        const form = new FormData();
        form.append('audio', state.identify.blob, 'voice.webm');

        const res = await fetch('/api/identify', { method: 'POST', body: form });
        const data = await res.json();

        if (res.ok) {
            if (data.identified) {
                const scoreClass = data.score >= 85 ? 'high' : data.score >= 70 ? 'medium' : 'low';
                let html = `
          <div class="result-title">✓ Identity Confirmed</div>
          <div class="result-name">Hello, ${escHtml(data.name)}!</div>`;

                if (data.note) {
                    html += `
                    <div style="margin: 12px 0; padding: 12px; background: rgba(167, 139, 250, 0.08); border: 1px solid rgba(167, 139, 250, 0.2); border-radius: 12px; text-align: left;">
                        <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--purple); font-weight: 700; margin-bottom: 4px;">Saved Note</div>
                        <div style="font-size: 0.95rem; line-height: 1.4; color: var(--text-primary); font-style: italic;">"${escHtml(data.note)}"</div>
                    </div>`;
                }

                html += `
          <div class="score-display">
            <div class="score-label">Voice Match Score</div>
            <div class="score-bar-wrap"><div class="score-bar ${scoreClass}" style="width:0%" id="main-score-bar"></div></div>
            <div class="score-value ${scoreClass}">${data.score} / 100</div>
          </div>
          
          <div style="margin-top: 24px; display: flex; justify-content: center;">
              <button class="btn btn-ghost" onclick="confirmDelete('${escAttr(data.name)}', 'identify-result')">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                  Delete My Voice Profile
              </button>
          </div>`;

                showResult('identify-result', 'success', null, null, html);

                // Animate bars
                setTimeout(() => {
                    const mainBar = document.getElementById('main-score-bar');
                    if (mainBar) mainBar.style.width = `${data.score}%`;
                }, 50);

            } else {
                let html = `
          <div class="result-title">✗ Not Recognized</div>
          <div class="result-msg">${escHtml(data.message || 'Voice did not match any enrolled profile.')}</div>`;

                showResult('identify-result', 'error', null, null, html);
            }
        } else {
            showResult('identify-result', 'error', 'Error', data.error || 'Unknown error');
        }
    } catch (err) {
        showResult('identify-result', 'error', 'Network Error', err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg> Identify Voice';
    }
}

// ─── Manage Users ─────────────────────────────────────────────────────────────
async function loadUsers() {
    const list = document.getElementById('users-list');
    const footer = document.getElementById('manage-footer');
    list.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><span>Loading users...</span></div>';
    footer.style.display = 'none';

    try {
        const res = await fetch('/api/users');
        const users = await res.json();

        if (!users.length) {
            list.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        <p>No users enrolled yet.<br>Add someone first!</p>
      </div>`;
            return;
        }

        footer.style.display = 'block';
        list.innerHTML = users.map(u => {
            const initials = u.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
            return `<div class="user-card">
        <div class="user-avatar">${escHtml(initials)}</div>
        <div class="user-info">
          <div class="user-name">${escHtml(u.name)}</div>
          <div class="user-note">${u.note ? escHtml(u.note) : '<span style="opacity: 0.5;">No note</span>'}</div>
        </div>
        <button class="user-delete-btn" onclick="confirmDelete('${escAttr(u.name)}', 'manage-result')" title="Delete ${escHtml(u.name)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        </button>
      </div>`;
        }).join('');

    } catch (err) {
        list.innerHTML = `<div class="empty-state"><p>Failed to load users: ${escHtml(err.message)}</p></div>`;
    }
}

function confirmDeleteAll() {
    pendingDeleteName = 'ALL USERS';
    document.getElementById('modal-msg').textContent = `Are you sure you want to delete ALL voice profiles? This cannot be undone.`;
    document.getElementById('modal-overlay').classList.add('active');
    document.getElementById('modal-confirm-btn').onclick = () => deleteAllUsers();
}

async function deleteAllUsers() {
    closeModal();
    try {
        const res = await fetch('/api/users', { method: 'DELETE' });
        const data = await res.json();
        if (res.ok && data.success) {
            showResult('manage-result', 'success', '✓ All Profiles Deleted', 'Every voice profile has been removed.');
            loadUsers();
        } else {
            alert(data.error || 'Failed to delete all users');
        }
    } catch (err) {
        alert(err.message);
    }
}

function confirmDelete(name, resultBoxId) {
    pendingDeleteName = name;
    document.getElementById('modal-msg').textContent = `Delete voice profile for "${name}"? This action cannot be undone.`;
    document.getElementById('modal-overlay').classList.add('active');
    document.getElementById('modal-confirm-btn').onclick = () => deleteUser(name, resultBoxId);
}

function closeModal() {
    document.getElementById('modal-overlay').classList.remove('active');
    pendingDeleteName = null;
}

async function deleteUser(name, resultBoxId) {
    closeModal();
    try {
        const res = await fetch(`/api/users/${encodeURIComponent(name)}`, { method: 'DELETE' });
        const data = await res.json();
        if (res.ok && data.success) {
            if (resultBoxId === 'manage-result') {
                showResult(resultBoxId, 'success', '✓ Profile Deleted', `Profile for "${name}" has been removed.`);
                loadUsers();
            } else if (resultBoxId === 'identify-result') {
                showResult(resultBoxId, 'success', '✓ Profile Deleted', `Your voice profile for "${name}" has been permanently removed.`);
            } else {
                alert(`${name} has been deleted.`);
                showScreen('welcome');
            }
        } else {
            alert(data.error || 'Failed to delete user');
        }
    } catch (err) {
        alert(err.message);
    }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function showResult(id, type, title, msg, customHtml) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `result-box ${type}`;
    if (customHtml) {
        el.innerHTML = customHtml;
    } else {
        el.innerHTML = `${title ? `<div class="result-title">${escHtml(title)}</div>` : ''}
                    ${msg ? `<div class="result-msg">${escHtml(msg)}</div>` : ''}`;
    }
    el.style.display = 'block';
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escAttr(str) {
    return String(str).replace(/'/g, "\\'").replace(/"/g, '&quot;');
}
