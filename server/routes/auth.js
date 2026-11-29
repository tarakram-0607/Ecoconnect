const express = require('express');
const User = require('../models/User');
const { signToken, requireCitizen } = require('../middleware/auth');

const router = express.Router();

// Citizen login / registration (preserves existing phone + name demo flow)
router.post('/citizen', async (req, res) => {
    try {
        const phone = String(req.body.phone || '').trim();
        const name = String(req.body.name || 'Eco Warrior').trim() || 'Eco Warrior';

        if (!/^\d{10}$/.test(phone)) {
            return res.status(400).json({ error: 'Valid 10-digit phone number is required.' });
        }

        let user = await User.findOne({ phone });
        if (!user) {
            user = await User.create({
                name,
                phone,
                role: 'citizen'
            });
        } else if (req.body.name && req.body.name.trim() && user.name !== name) {
            user.name = name;
            await user.save();
        }

        const token = signToken({
            id: user._id.toString(),
            name: user.name,
            phone: user.phone,
            role: 'citizen'
        });

        return res.json({
            token,
            user: {
                id: user._id.toString(),
                name: user.name,
                phone: user.phone,
                role: 'citizen',
                ecoCoins: user.ecoCoins || 0,
                ecoScore: user.ecoScore || 0
            }
        });
    } catch (err) {
        console.error('[Auth] Citizen login error:', err);
        return res.status(500).json({ error: 'Failed to authenticate citizen.' });
    }
});

// Municipal Authority / Admin login
router.post('/admin', async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const password = String(req.body.password || '');

        const expectedUser = process.env.ADMIN_USERNAME || 'admin';
        const expectedPass = process.env.ADMIN_PASSWORD || 'admin123';

        if (username !== expectedUser || password !== expectedPass) {
            return res.status(401).json({ error: 'Invalid municipal authority credentials.' });
        }

        let adminUser = await User.findOne({ username });
        if (!adminUser) {
            adminUser = await User.create({
                name: 'Municipal Authority Admin',
                username,
                role: 'admin'
            });
        }

        const token = signToken({
            id: adminUser._id.toString(),
            name: adminUser.name,
            username: adminUser.username,
            role: 'admin'
        });

        return res.json({
            token,
            user: {
                id: adminUser._id.toString(),
                name: adminUser.name,
                username: adminUser.username,
                role: 'admin'
            }
        });
    } catch (err) {
        console.error('[Auth] Admin login error:', err);
        return res.status(500).json({ error: 'Failed to authenticate municipal authority.' });
    }
});

// Get current citizen profile & live Eco Coins balance
router.get('/me', requireCitizen, async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ error: 'User not found.' });
        }
        return res.json({
            user: {
                id: user._id.toString(),
                name: user.name,
                phone: user.phone,
                role: user.role,
                ecoCoins: user.ecoCoins || 0,
                ecoScore: user.ecoScore || 0
            }
        });
    } catch (err) {
        console.error('[Auth] Me error:', err);
        return res.status(500).json({ error: 'Failed to load user profile.' });
    }
});

// Redeem Eco Coins for an eco product
router.post('/redeem', requireCitizen, async (req, res) => {
    try {
        const coins = Number(req.body.coins);
        const itemName = String(req.body.itemName || 'Eco Product').trim();
        if (!Number.isFinite(coins) || coins <= 0) {
            return res.status(400).json({ error: 'Valid coin amount is required.' });
        }

        const updated = await User.findOneAndUpdate(
            { _id: req.user.id, ecoCoins: { $gte: coins } },
            { $inc: { ecoCoins: -coins } },
            { returnDocument: 'after' }
        );

        if (!updated) {
            return res.status(400).json({
                error: `Not enough Eco Coins to redeem ${itemName}. Raise verified waste complaints to earn more!`
            });
        }

        return res.json({
            message: `Redeemed ${itemName} for ${coins} Eco Coins!`,
            ecoCoins: updated.ecoCoins,
            ecoScore: updated.ecoScore
        });
    } catch (err) {
        console.error('[Auth] Redeem error:', err);
        return res.status(500).json({ error: 'Failed to redeem Eco Coins.' });
    }
});

module.exports = router;
