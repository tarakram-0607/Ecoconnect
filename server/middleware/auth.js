const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'ecoconnect-dev-secret-change-in-production';

function signToken(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

function verifyToken(token) {
    return jwt.verify(token, JWT_SECRET);
}

function extractToken(req) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    if (req.query && req.query.token) {
        return String(req.query.token);
    }
    return null;
}

function requireAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
        return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    try {
        req.user = verifyToken(token);
        return next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired session token. Please log in again.' });
    }
}

function requireCitizen(req, res, next) {
    return requireAuth(req, res, () => {
        if (req.user.role !== 'citizen' && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Citizen role required.' });
        }
        return next();
    });
}

function requireAdmin(req, res, next) {
    return requireAuth(req, res, () => {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Municipal authority (admin) role required.' });
        }
        return next();
    });
}

module.exports = {
    signToken,
    verifyToken,
    requireAuth,
    requireCitizen,
    requireAdmin
};
