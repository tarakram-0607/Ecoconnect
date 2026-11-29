require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { connectDB } = require('./db');
const { ingestKnowledgeBase } = require('./rag/ingest');
const authRoutes = require('./routes/auth');
const complaintRoutes = require('./routes/complaints');
const geocodeRoutes = require('./routes/geocode');
const chatbotRoutes = require('./routes/chatbot');

function createApp() {
    const app = express();
    const rootDir = path.join(__dirname, '..');

    app.use(cors());
    app.use(express.json({ limit: '6mb' }));
    app.use(express.urlencoded({ extended: true }));

    // Block direct web access to backend source, env, and package files
    app.use((req, res, next) => {
        const reqPath = req.path.toLowerCase();
        if (
            reqPath.startsWith('/server') ||
            reqPath.startsWith('/node_modules') ||
            reqPath.startsWith('/.git') ||
            reqPath === '/.env' ||
            reqPath === '/.env.example' ||
            reqPath === '/package.json' ||
            reqPath === '/package-lock.json'
        ) {
            return res.status(404).send('Not found');
        }
        return next();
    });

    app.get('/api/health', (_req, res) => {
        res.json({ ok: true, service: 'EcoConnect API' });
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/complaints', complaintRoutes);
    app.use('/api/geocode', geocodeRoutes);
    app.use('/api/chatbot', chatbotRoutes);

    app.use('/uploads', express.static(path.join(rootDir, 'uploads')));
    app.use(express.static(rootDir));

    return app;
}

async function startServer(port = Number(process.env.PORT) || 3000) {
    const dbInfo = await connectDB();
    try {
        const ragStats = await ingestKnowledgeBase({ generateEmbeddings: true });
        console.log(
            `[RAG] Indexed ${ragStats.totalChunks} knowledge chunks in MongoDB (${ragStats.embeddedChunks} embedded; Gemini=${ragStats.geminiConfigured})`
        );
    } catch (err) {
        console.warn('[RAG] Initial knowledge ingestion skipped:', err.message);
    }
    const app = createApp();
    return new Promise((resolve) => {
        const server = app.listen(port, () => {
            const actualPort = server.address().port;
            console.log(`[Server] EcoConnect running at http://localhost:${actualPort} (DB mode: ${dbInfo.mode})`);
            resolve({ app, server, port: actualPort, dbInfo });
        });
    });
}

if (require.main === module) {
    startServer().catch((err) => {
        console.error('[Server] Startup failed:', err);
        process.exit(1);
    });
}

module.exports = {
    createApp,
    startServer
};
