const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const mongoose = require('mongoose');
const {
    Complaint,
    COMPLAINT_CATEGORIES,
    COMPLAINT_STATUSES
} = require('../models/Complaint');
const User = require('../models/User');
const { requireCitizen, requireAdmin } = require('../middleware/auth');
const { addSseClient, broadcastEvent } = require('../sse');

const COMPLAINT_SUBMIT_COINS = 25;
const COMPLAINT_SUBMIT_SCORE = 50;
const COMPLAINT_VERIFY_COINS = 25;
const COMPLAINT_VERIFY_SCORE = 50;

const router = express.Router();

const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
        const safeExt = path.extname(file.originalname || '.jpg').replace(/[^a-zA-Z0-9.]/g, '') || '.jpg';
        cb(null, `complaint-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
    fileFilter: (_req, file, cb) => {
        if (!file.mimetype || !file.mimetype.startsWith('image/')) {
            return cb(new Error('Only image files are allowed for photograph proof.'));
        }
        return cb(null, true);
    }
});

function handleUpload(req, res, next) {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
        upload.single('photo')(req, res, (err) => {
            if (err) {
                return res.status(400).json({ error: err.message || 'Invalid photograph upload.' });
            }
            return next();
        });
    } else {
        return next();
    }
}

function generateComplaintCode() {
    const num = Math.floor(100000 + Math.random() * 900000);
    return `ECO-${num}`;
}

async function createUniqueComplaintCode() {
    for (let i = 0; i < 5; i++) {
        const code = generateComplaintCode();
        const exists = await Complaint.exists({ complaintCode: code });
        if (!exists) return code;
    }
    return `ECO-${Date.now().toString().slice(-6)}`;
}

// SSE stream for live map and dashboard updates
router.get('/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: Date.now() })}\n\n`);
    addSseClient(res);

    const heartbeat = setInterval(() => {
        try {
            res.write(`: heartbeat\n\n`);
        } catch (_err) {
            clearInterval(heartbeat);
        }
    }, 25000);

    req.on('close', () => clearInterval(heartbeat));
});

// Distinct PIN codes with counts
router.get('/pincodes', async (_req, res) => {
    try {
        const aggregated = await Complaint.aggregate([
            {
                $group: {
                    _id: '$pinCode',
                    total: { $sum: 1 },
                    pending: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, 1, 0] } },
                    inProgress: {
                        $sum: {
                            $cond: [{ $in: ['$status', ['In Progress', 'Awaiting Verification']] }, 1, 0]
                        }
                    },
                    verified: { $sum: { $cond: [{ $eq: ['$status', 'Verified'] }, 1, 0] } }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        const pinCodes = aggregated.map((item) => ({
            pinCode: item._id,
            total: item.total,
            pending: item.pending,
            inProgress: item.inProgress,
            verified: item.verified
        }));

        return res.json({ pinCodes });
    } catch (err) {
        console.error('[Complaints] Pincodes error:', err);
        return res.status(500).json({ error: 'Failed to load PIN code statistics.' });
    }
});

// List complaints with optional filters: pinCode, category, status, citizenPhone, search
router.get('/', async (req, res) => {
    try {
        const filter = {};
        const { pinCode, category, status, citizenPhone, search } = req.query;

        if (pinCode) {
            const trimmedPin = String(pinCode).trim();
            if (!/^\d{1,6}$/.test(trimmedPin)) {
                return res.status(400).json({ error: 'Invalid PIN code filter.' });
            }
            filter.pinCode = trimmedPin.length === 6 ? trimmedPin : new RegExp(`^${trimmedPin}`);
        }

        if (category && category !== 'All') {
            filter.category = String(category).trim();
        }

        if (status && status !== 'All') {
            if (status === 'In Progress Group') {
                filter.status = { $in: ['In Progress', 'Awaiting Verification'] };
            } else {
                filter.status = String(status).trim();
            }
        }

        if (citizenPhone) {
            filter.citizenPhone = String(citizenPhone).trim();
        }

        if (search) {
            const regex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [
                { complaintCode: regex },
                { locationName: regex },
                { pinCode: regex },
                { category: regex },
                { description: regex }
            ];
        }

        const complaints = await Complaint.find(filter).sort({ createdAt: -1 });
        const allComplaints = Object.keys(filter).length === 0
            ? complaints
            : await Complaint.find({}, 'status');

        const counts = {
            total: allComplaints.length,
            pending: allComplaints.filter((c) => c.status === 'Pending').length,
            inProgress: allComplaints.filter((c) => c.status === 'In Progress' || c.status === 'Awaiting Verification').length,
            verified: allComplaints.filter((c) => c.status === 'Verified').length
        };

        return res.json({
            complaints: complaints.map((c) => c.toJSON()),
            counts
        });
    } catch (err) {
        console.error('[Complaints] List error:', err);
        return res.status(500).json({ error: 'Failed to fetch complaints.' });
    }
});

// Get single complaint by MongoDB _id or complaintCode
router.get('/:id', async (req, res) => {
    try {
        const idParam = String(req.params.id || '').trim();
        const query = mongoose.Types.ObjectId.isValid(idParam)
            ? { $or: [{ _id: idParam }, { complaintCode: idParam }] }
            : { complaintCode: idParam };

        const complaint = await Complaint.findOne(query);
        if (!complaint) {
            return res.status(404).json({ error: 'Complaint not found.' });
        }

        return res.json({ complaint: complaint.toJSON() });
    } catch (err) {
        console.error('[Complaints] Get error:', err);
        return res.status(500).json({ error: 'Failed to fetch complaint.' });
    }
});

// Citizen submits a new complaint
router.post('/', requireCitizen, handleUpload, async (req, res) => {
    try {
        const pinCode = String(req.body.pinCode || '').trim();
        const category = String(req.body.category || '').trim();
        const locationName = String(req.body.locationName || '').trim();
        const description = String(req.body.description || '').trim();
        const locationSource = ['gps', 'manual_map', 'pincode_lookup'].includes(req.body.locationSource)
            ? req.body.locationSource
            : 'manual_map';

        if (!/^\d{6}$/.test(pinCode)) {
            return res.status(400).json({ error: 'Please enter a valid 6-digit PIN code.' });
        }

        if (!COMPLAINT_CATEGORIES.includes(category)) {
            return res.status(400).json({
                error: `Invalid category. Must be one of: ${COMPLAINT_CATEGORIES.join(', ')}`
            });
        }

        if (!locationName) {
            return res.status(400).json({ error: 'Please enter a location address or landmark.' });
        }

        const lat = Number(req.body.lat);
        const lng = Number(req.body.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return res.status(400).json({
                error: 'Valid GPS or manual map coordinates (latitude and longitude) are required.'
            });
        }

        let photoUrl = '';
        if (req.file) {
            photoUrl = `/uploads/${req.file.filename}`;
        } else if (req.body.photoUrl) {
            photoUrl = String(req.body.photoUrl).trim();
        }

        if (!photoUrl) {
            return res.status(400).json({ error: 'Photograph proof is required.' });
        }

        const complaintCode = await createUniqueComplaintCode();
        const citizenName = req.user.name || String(req.body.citizenName || 'Eco Warrior').trim();
        const citizenPhone = req.user.phone || String(req.body.citizenPhone || '').trim();

        if (!citizenPhone) {
            return res.status(400).json({ error: 'Citizen phone identity is required.' });
        }

        const complaint = await Complaint.create({
            complaintCode,
            pinCode,
            category,
            locationName,
            description,
            photoUrl,
            coordinates: { lat, lng },
            locationSource,
            status: 'Pending',
            citizenName,
            citizenPhone,
            coinsAwarded: COMPLAINT_SUBMIT_COINS,
            statusHistory: [
                {
                    status: 'Pending',
                    updatedByRole: 'citizen',
                    note: `Reported under PIN ${pinCode} (${category})`
                }
            ]
        });

        const updatedUser = await User.findOneAndUpdate(
            { phone: citizenPhone },
            {
                $setOnInsert: { name: citizenName, phone: citizenPhone, role: 'citizen' },
                $inc: { ecoCoins: COMPLAINT_SUBMIT_COINS, ecoScore: COMPLAINT_SUBMIT_SCORE }
            },
            { upsert: true, returnDocument: 'after' }
        );

        const payload = complaint.toJSON();
        broadcastEvent('complaint:created', { complaint: payload });

        return res.status(201).json({
            message: `Complaint submitted successfully! You earned +${COMPLAINT_SUBMIT_COINS} Eco Coins.`,
            complaint: payload,
            coinsAwarded: COMPLAINT_SUBMIT_COINS,
            ecoCoins: updatedUser.ecoCoins,
            ecoScore: updatedUser.ecoScore
        });
    } catch (err) {
        console.error('[Complaints] Create error:', err);
        return res.status(400).json({ error: err.message || 'Failed to submit complaint.' });
    }
});

// Municipal authority updates complaint status (Pending -> In Progress / Awaiting Verification)
router.patch('/:id/status', requireAdmin, async (req, res) => {
    try {
        const idParam = String(req.params.id || '').trim();
        const nextStatus = String(req.body.status || '').trim();
        const authorityNotes = req.body.authorityNotes !== undefined
            ? String(req.body.authorityNotes).trim()
            : undefined;

        const allowedAdminStatuses = ['Pending', 'In Progress', 'Awaiting Verification'];
        if (!allowedAdminStatuses.includes(nextStatus)) {
            return res.status(400).json({
                error: `Municipal authority can set status to: ${allowedAdminStatuses.join(', ')}. Final green state requires citizen verification.`
            });
        }

        const query = mongoose.Types.ObjectId.isValid(idParam)
            ? { $or: [{ _id: idParam }, { complaintCode: idParam }] }
            : { complaintCode: idParam };

        const complaint = await Complaint.findOne(query);
        if (!complaint) {
            return res.status(404).json({ error: 'Complaint not found.' });
        }

        if (complaint.status === 'Verified') {
            return res.status(400).json({ error: 'Complaint is already completed and citizen verified.' });
        }

        complaint.status = nextStatus;
        if (authorityNotes !== undefined) {
            complaint.authorityNotes = authorityNotes;
        }
        complaint.statusHistory.push({
            status: nextStatus,
            updatedByRole: 'admin',
            note: authorityNotes || `Municipal authority updated status to ${nextStatus}`
        });

        await complaint.save();
        const payload = complaint.toJSON();
        broadcastEvent('complaint:updated', { complaint: payload });

        return res.json({
            message: `Status updated to ${nextStatus}.`,
            complaint: payload
        });
    } catch (err) {
        console.error('[Complaints] Status update error:', err);
        return res.status(500).json({ error: 'Failed to update complaint status.' });
    }
});

// Citizen verifies cleaning resolution -> turns marker Green ('Verified')
router.patch('/:id/verify', requireCitizen, async (req, res) => {
    try {
        const idParam = String(req.params.id || '').trim();
        const query = mongoose.Types.ObjectId.isValid(idParam)
            ? { $or: [{ _id: idParam }, { complaintCode: idParam }] }
            : { complaintCode: idParam };

        const complaint = await Complaint.findOne(query);
        if (!complaint) {
            return res.status(404).json({ error: 'Complaint not found.' });
        }

        if (req.user.role !== 'admin' && complaint.citizenPhone !== req.user.phone) {
            return res.status(403).json({
                error: 'Only the citizen who submitted this complaint can verify the cleaning resolution.'
            });
        }

        if (complaint.status === 'Verified') {
            return res.status(400).json({ error: 'Complaint is already verified.' });
        }

        if (!COMPLAINT_STATUSES.includes(complaint.status) || complaint.status === 'Pending') {
            return res.status(400).json({
                error: 'Municipal authorities must start or complete cleaning before citizen verification.'
            });
        }

        complaint.status = 'Verified';
        complaint.verifiedAt = new Date();
        complaint.coinsAwarded = (complaint.coinsAwarded || 0) + COMPLAINT_VERIFY_COINS;
        complaint.statusHistory.push({
            status: 'Verified',
            updatedByRole: 'citizen',
            note: String(req.body.note || 'Citizen verified cleaning completion.').trim()
        });

        await complaint.save();

        const updatedUser = await User.findOneAndUpdate(
            { phone: complaint.citizenPhone },
            { $inc: { ecoCoins: COMPLAINT_VERIFY_COINS, ecoScore: COMPLAINT_VERIFY_SCORE } },
            { returnDocument: 'after' }
        );

        const payload = complaint.toJSON();
        broadcastEvent('complaint:updated', { complaint: payload });

        return res.json({
            message: `Cleaning verified! Marker updated to green and you earned +${COMPLAINT_VERIFY_COINS} bonus Eco Coins.`,
            complaint: payload,
            bonusCoins: COMPLAINT_VERIFY_COINS,
            ecoCoins: updatedUser ? updatedUser.ecoCoins : undefined,
            ecoScore: updatedUser ? updatedUser.ecoScore : undefined
        });
    } catch (err) {
        console.error('[Complaints] Verify error:', err);
        return res.status(500).json({ error: 'Failed to verify complaint resolution.' });
    }
});

module.exports = router;
