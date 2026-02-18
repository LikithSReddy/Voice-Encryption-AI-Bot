const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

function loadUsers() {
    try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); }
    catch { return []; }
}

function saveUsers(users) {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

function testEnroll() {
    console.log('--- Diagnostic: Testing Enrollment Data Persistence ---');
    const users = loadUsers();
    console.log(`Current users: ${users.length}`);

    const testUser = {
        name: 'TestUser',
        note: 'This is a test note to verify persistence',
        features: Array(60).fill(0.1), // Dummy features
        enrolledAt: new Date().toISOString()
    };

    // Update or push
    const idx = users.findIndex(u => u.name === testUser.name);
    if (idx >= 0) users[idx] = testUser;
    else users.push(testUser);

    saveUsers(users);
    console.log('Saved TestUser with note.');

    const verifiedUsers = loadUsers();
    const verified = verifiedUsers.find(u => u.name === 'TestUser');
    if (verified && verified.note === testUser.note) {
        console.log('SUCCESS: Note persisted correctly in users.json');
    } else {
        console.log('FAILURE: Note did not persist!');
        console.log('Result:', verified);
    }
}

testEnroll();
