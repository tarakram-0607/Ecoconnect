const express = require('express');
const KnowledgeChunk = require('../models/KnowledgeChunk');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { getGeminiConfig } = require('../rag/geminiClient');
const { ingestKnowledgeBase } = require('../rag/ingest');
const { answerWithRag } = require('../rag/generator');

const router = express.Router();

// Ensure knowledge base is populated if empty (e.g., when tests create app directly)
async function ensureIndexed() {
    const count = await KnowledgeChunk.countDocuments({});
    if (count === 0) {
        await ingestKnowledgeBase({ generateEmbeddings: true });
    }
}

router.get('/status', async (_req, res) => {
    try {
        await ensureIndexed();
        const { configured, generationModel, embeddingModel } = getGeminiConfig();
        const [totalChunks, embeddedChunks] = await Promise.all([
            KnowledgeChunk.countDocuments({}),
            KnowledgeChunk.countDocuments({ 'embedding.0': { $exists: true } })
        ]);

        return res.json({
            geminiConfigured: configured,
            generationModel,
            embeddingModel,
            totalChunks,
            embeddedChunks
        });
    } catch (err) {
        console.error('[Chatbot] Status error:', err);
        return res.status(500).json({ error: 'Failed to inspect RAG status.' });
    }
});

router.post('/reindex', requireAdmin, async (_req, res) => {
    try {
        const stats = await ingestKnowledgeBase({ generateEmbeddings: true });
        return res.json({
            message: 'Knowledge base re-indexed in MongoDB.',
            ...stats
        });
    } catch (err) {
        console.error('[Chatbot] Reindex error:', err);
        return res.status(500).json({ error: 'Failed to re-index knowledge base.' });
    }
});

router.post('/', async (req, res) => {
    try {
        const message = String(req.body.message || '').trim();
        const history = Array.isArray(req.body.history) ? req.body.history : [];

        if (!message) {
            return res.status(400).json({ error: 'Please enter a question for EcoBot.' });
        }

        await ensureIndexed();

        let user = null;
        const authHeader = req.headers.authorization || '';
        if (authHeader.startsWith('Bearer ')) {
            try {
                user = verifyToken(authHeader.slice(7).trim());
            } catch (_err) {
                user = null;
            }
        }

        const result = await answerWithRag({ message, history, user });
        return res.json(result);
    } catch (err) {
        console.error('[Chatbot] RAG error:', err);
        return res.status(500).json({ error: 'EcoBot RAG encountered an error while processing your question.' });
    }
});

module.exports = router;
