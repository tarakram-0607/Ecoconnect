const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Force isolated in-memory MongoDB for deterministic test runs
process.env.USE_MEMORY_MONGO = 'true';
const savedGeminiKey = process.env.GEMINI_API_KEY;
process.env.GEMINI_API_KEY = 'test-gemini-key';

// Mock Gemini HTTP calls during automated tests for instant, deterministic runs
const origFetch = global.fetch;
let capturedPrompt = '';
global.fetch = async (url, opts) => {
    const urlStr = String(url);
    if (urlStr.includes('generativelanguage.googleapis.com') && urlStr.includes(':embedContent')) {
        const parsed = JSON.parse(opts?.body || '{}');
        const text = (parsed?.content?.parts?.[0]?.text || '').toLowerCase();
        const vec = [
            text.includes('hdpe') || text.includes('plastic') ? 0.95 : 0.1,
            text.includes('green bin') || text.includes('segregation') ? 0.95 : 0.1,
            text.includes('pin') || text.includes('marker') ? 0.95 : 0.1,
            0.2
        ];
        return new Response(JSON.stringify({ embedding: { values: vec } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    }
    if (urlStr.includes('generativelanguage.googleapis.com') && urlStr.includes(':generateContent')) {
        const parsed = JSON.parse(opts?.body || '{}');
        const contents = parsed?.contents || [];
        capturedPrompt = contents[contents.length - 1]?.parts?.[0]?.text || '';
        let generatedText = 'EcoBot RAG answer.';
        if (capturedPrompt.includes('HDPE')) {
            generatedText = 'HDPE (Type 2 plastic) is highly recyclable in the Blue Bin, and PIN 110001 currently has 2 complaints.';
        } else if (capturedPrompt.includes('green, blue, and red bins')) {
            generatedText = 'Green Bin is for wet waste, Blue Bin is for dry waste, and Red Bin is for hazardous waste.';
        } else if (capturedPrompt.includes('solar inverters')) {
            generatedText = 'Solar inverters are e-waste and should not be disposed in kitchen waste.';
        } else if (capturedPrompt.includes('Show my complaints') || capturedPrompt.includes('Status of ECO-')) {
            const allCodes = [...capturedPrompt.matchAll(/ECO-\d+/gi)].map(m => m[0]);
            generatedText = `Complaints found: ${allCodes.join(', ')} - Verified and marked Green in your reports.`;
        } else if (capturedPrompt.includes('PIN 110001')) {
            generatedText = 'PIN 110001 has Total=2 complaints registered in the community cleanliness map.';
        }
        return new Response(
            JSON.stringify({
                candidates: [{ content: { parts: [{ text: generatedText }] } }]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
    }
    return origFetch(url, opts);
};

const { startServer } = require('../server/index');
const { disconnectDB } = require('../server/db');
const { Complaint } = require('../server/models/Complaint');

// 1x1 valid PNG bytes for multipart upload testing
const TINY_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);

test('Complete PIN-based bin cleaning workflow (API + MongoDB + SSE)', async (t) => {
    let sseAbort = null;
    const { server, port } = await startServer(0);
    const baseUrl = `http://127.0.0.1:${port}`;
    const uploadedFiles = [];

    t.after(async () => {
        if (sseAbort) sseAbort.abort();
        global.fetch = origFetch;
        for (const filePath of uploadedFiles) {
            try {
                if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            } catch (_err) {
                // ignore cleanup errors
            }
        }
        if (savedGeminiKey !== undefined) {
            process.env.GEMINI_API_KEY = savedGeminiKey;
        }
        await new Promise((resolve) => server.close(resolve));
        await disconnectDB();
    });

    // 1. Authenticate citizen & admin
    const citizenRes = await fetch(`${baseUrl}/api/auth/citizen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9876543210', name: 'Aarav Citizen' })
    });
    assert.equal(citizenRes.status, 200);
    const citizenAuth = await citizenRes.json();
    assert.ok(citizenAuth.token);

    const otherCitizenRes = await fetch(`${baseUrl}/api/auth/citizen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9123456789', name: 'Other Citizen' })
    });
    const otherCitizenAuth = await otherCitizenRes.json();

    const adminRes = await fetch(`${baseUrl}/api/auth/admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    assert.equal(adminRes.status, 200);
    const adminAuth = await adminRes.json();
    assert.equal(adminAuth.user.role, 'admin');

    // 2. Connect SSE client to verify real-time broadcasts
    sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/complaints/stream`, {
        signal: sseAbort.signal
    });
    assert.equal(sseRes.status, 200);
    const sseReader = sseRes.body.getReader();
    const sseDecoder = new TextDecoder();
    let sseBuffer = '';

    async function waitForSseEvent(expectedEvent) {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            if (sseBuffer.includes(`event: ${expectedEvent}`)) {
                return true;
            }
            const { value, done } = await sseReader.read();
            if (done) break;
            sseBuffer += sseDecoder.decode(value, { stream: true });
            if (sseBuffer.includes(`event: ${expectedEvent}`)) {
                return true;
            }
        }
        return false;
    }

    assert.equal(await waitForSseEvent('connected'), true);

    // 3. Validate invalid PIN code & missing coordinates rejection
    const badPinForm = new FormData();
    badPinForm.append('pinCode', '1234');
    badPinForm.append('category', 'Overflowing Dustbin');
    badPinForm.append('locationName', 'Main Market');
    badPinForm.append('lat', '28.6139');
    badPinForm.append('lng', '77.2090');
    badPinForm.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'bin.png');

    const badPinRes = await fetch(`${baseUrl}/api/complaints`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${citizenAuth.token}` },
        body: badPinForm
    });
    assert.equal(badPinRes.status, 400);

    const missingCoordsForm = new FormData();
    missingCoordsForm.append('pinCode', '110001');
    missingCoordsForm.append('category', 'Overflowing Dustbin');
    missingCoordsForm.append('locationName', 'Main Market');
    missingCoordsForm.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'bin.png');

    const missingCoordsRes = await fetch(`${baseUrl}/api/complaints`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${citizenAuth.token}` },
        body: missingCoordsForm
    });
    assert.equal(missingCoordsRes.status, 400);

    // 4. Geocode PIN helper check
    const geoRes = await fetch(`${baseUrl}/api/geocode/pincode/110001`);
    assert.equal(geoRes.status, 200);
    const geoData = await geoRes.json();
    assert.ok(Number.isFinite(geoData.lat) && Number.isFinite(geoData.lng));

    // 5. Submit Complaint #1 under PIN 110001 -> saved in MongoDB -> Red marker
    const form1 = new FormData();
    form1.append('pinCode', '110001');
    form1.append('category', 'Overflowing Dustbin');
    form1.append('locationName', 'Connaught Place Gate 2');
    form1.append('description', 'Bin overflowing since morning');
    form1.append('lat', '28.6315');
    form1.append('lng', '77.2167');
    form1.append('locationSource', 'manual_map');
    form1.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'overflow.png');

    const create1Res = await fetch(`${baseUrl}/api/complaints`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${citizenAuth.token}` },
        body: form1
    });
    assert.equal(create1Res.status, 201);
    const created1 = await create1Res.json();
    const complaint1 = created1.complaint;
    assert.equal(created1.coinsAwarded, 25);
    assert.equal(created1.ecoCoins, 25);
    assert.equal(complaint1.pinCode, '110001');
    assert.equal(complaint1.category, 'Overflowing Dustbin');
    assert.equal(complaint1.status, 'Pending');
    assert.equal(complaint1.markerColor, 'red');
    assert.ok(complaint1.photoUrl.startsWith('/uploads/'));
    uploadedFiles.push(path.join(__dirname, '..', complaint1.photoUrl));

    // Verify record exists in MongoDB directly
    const dbRecord = await Complaint.findById(complaint1.id);
    assert.ok(dbRecord);
    assert.equal(dbRecord.pinCode, '110001');

    // Verify SSE emitted complaint:created
    assert.equal(await waitForSseEvent('complaint:created'), true);
    sseBuffer = '';

    // 6. Submit Complaint #2 under the SAME PIN 110001 at another location
    const form2 = new FormData();
    form2.append('pinCode', '110001');
    form2.append('category', 'Plastic Waste Accumulation');
    form2.append('locationName', 'Janpath Lane');
    form2.append('lat', '28.6260');
    form2.append('lng', '77.2195');
    form2.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'plastic.png');

    const create2Res = await fetch(`${baseUrl}/api/complaints`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${citizenAuth.token}` },
        body: form2
    });
    assert.equal(create2Res.status, 201);
    const created2 = await create2Res.json();
    assert.equal(created2.coinsAwarded, 25);
    assert.equal(created2.ecoCoins, 50);
    uploadedFiles.push(path.join(__dirname, '..', created2.complaint.photoUrl));

    // Check both appear when filtering by PIN 110001
    const pinFilterRes = await fetch(`${baseUrl}/api/complaints?pinCode=110001`);
    const pinFilterData = await pinFilterRes.json();
    assert.equal(pinFilterData.complaints.length, 2);

    // Check category filter
    const catFilterRes = await fetch(`${baseUrl}/api/complaints?pinCode=110001&category=Plastic%20Waste%20Accumulation`);
    const catFilterData = await catFilterRes.json();
    assert.equal(catFilterData.complaints.length, 1);
    assert.equal(catFilterData.complaints[0].complaintCode, created2.complaint.complaintCode);

    // 7. Role check: citizen cannot update municipal status
    const forbiddenStatusRes = await fetch(`${baseUrl}/api/complaints/${complaint1.id}/status`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${citizenAuth.token}`
        },
        body: JSON.stringify({ status: 'In Progress' })
    });
    assert.equal(forbiddenStatusRes.status, 403);

    // Citizen cannot verify before authority starts/completes cleaning
    const prematureVerifyRes = await fetch(`${baseUrl}/api/complaints/${complaint1.id}/verify`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${citizenAuth.token}`
        },
        body: JSON.stringify({})
    });
    assert.equal(prematureVerifyRes.status, 400);

    // 8. Authority updates status -> In Progress -> Marker turns Blue
    const statusUpdateRes = await fetch(`${baseUrl}/api/complaints/${complaint1.id}/status`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuth.token}`
        },
        body: JSON.stringify({ status: 'In Progress', authorityNotes: 'Sanitation truck dispatched' })
    });
    assert.equal(statusUpdateRes.status, 200);
    const statusUpdated = await statusUpdateRes.json();
    assert.equal(statusUpdated.complaint.status, 'In Progress');
    assert.equal(statusUpdated.complaint.markerColor, 'blue');
    assert.equal(await waitForSseEvent('complaint:updated'), true);
    sseBuffer = '';

    // 9. Another citizen cannot verify someone else's complaint
    const wrongCitizenVerifyRes = await fetch(`${baseUrl}/api/complaints/${complaint1.id}/verify`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${otherCitizenAuth.token}`
        },
        body: JSON.stringify({})
    });
    assert.equal(wrongCitizenVerifyRes.status, 403);

    // 10. Reporting citizen verifies resolution -> Marker turns Green
    const verifyRes = await fetch(`${baseUrl}/api/complaints/${complaint1.id}/verify`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${citizenAuth.token}`
        },
        body: JSON.stringify({ note: 'Area is completely clean now' })
    });
    assert.equal(verifyRes.status, 200);
    const verified = await verifyRes.json();
    assert.equal(verified.complaint.status, 'Verified');
    assert.equal(verified.complaint.markerColor, 'green');
    assert.equal(verified.bonusCoins, 25);
    assert.equal(verified.ecoCoins, 75);
    assert.ok(verified.complaint.verifiedAt);
    assert.equal(await waitForSseEvent('complaint:updated'), true);

    // Check /api/auth/me & /api/auth/redeem Eco Coins balance
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${citizenAuth.token}` }
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.user.ecoCoins, 75);

    const redeemOkRes = await fetch(`${baseUrl}/api/auth/redeem`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${citizenAuth.token}`
        },
        body: JSON.stringify({ coins: 50, itemName: 'Bamboo Toothbrush (Set of 4)' })
    });
    assert.equal(redeemOkRes.status, 200);
    const redeemOk = await redeemOkRes.json();
    assert.equal(redeemOk.ecoCoins, 25);

    const redeemFailRes = await fetch(`${baseUrl}/api/auth/redeem`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${citizenAuth.token}`
        },
        body: JSON.stringify({ coins: 100, itemName: 'Cotton Tote Bag' })
    });
    assert.equal(redeemFailRes.status, 400);

    // 11. Filter by status=Verified returns only the verified complaint
    const verifiedFilterRes = await fetch(`${baseUrl}/api/complaints?status=Verified`);
    const verifiedFilterData = await verifiedFilterRes.json();
    assert.equal(verifiedFilterData.complaints.length, 1);
    assert.equal(verifiedFilterData.complaints[0].id, complaint1.id);

    // 12. Chatbot RAG (MongoDB KnowledgeChunk retrieval + live MongoDB queries + Gemini Vector RAG)
    const statusRes = await fetch(`${baseUrl}/api/chatbot/status`);
    assert.equal(statusRes.status, 200);
    const ragStatus = await statusRes.json();
    assert.ok(ragStatus.totalChunks >= 8);

    async function askBot(message, token = null) {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const r = await fetch(`${baseUrl}/api/chatbot`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ message })
        });
        assert.equal(r.status, 200);
        return r.json();
    }

    const qBinColors = await askBot('Which waste goes in green, blue, and red bins?');
    const qHdpe = await askBot('Is HDPE plastic recyclable?');
    const qPin = await askBot('Check complaints in PIN 110001');
    const qCode = await askBot(`Status of ${complaint1.complaintCode}`);
    const qMine = await askBot('Show my complaints', citizenAuth.token);
    const qUnknown = await askBot('Can I dispose solar inverters in kitchen waste?');

    assert.match(qBinColors.reply, /Green Bin/i);
    assert.ok(Array.isArray(qBinColors.sources) && qBinColors.sources.length > 0);
    assert.match(qHdpe.reply, /HDPE/i);
    assert.notEqual(qBinColors.reply, qHdpe.reply);
    assert.match(qPin.reply, /110001/);
    assert.match(qPin.reply, /Total=2/);
    assert.match(qCode.reply, new RegExp(complaint1.complaintCode));
    assert.match(qCode.reply, /Verified/);
    assert.match(qMine.reply, new RegExp(complaint1.complaintCode));
    assert.notEqual(qUnknown.reply, qBinColors.reply);

    // Verify re-indexing embedded chunks
    const reindexRes = await fetch(`${baseUrl}/api/chatbot/reindex`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminAuth.token}` }
    });
    assert.equal(reindexRes.status, 200);
    const reindexData = await reindexRes.json();
    assert.equal(reindexData.embeddedChunks, reindexData.totalChunks);

    const ragRes = await askBot('Can I recycle HDPE in PIN 110001?');
    assert.equal(ragRes.mode, 'gemini-vector-rag');
    assert.match(ragRes.reply, /HDPE/);
    assert.match(capturedPrompt, /Retrieved Context:/);
    assert.match(capturedPrompt, /110001/);
    assert.ok(ragRes.sources.length >= 2);

    global.fetch = origFetch;
    sseAbort.abort();
});
