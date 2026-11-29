const KnowledgeChunk = require('../models/KnowledgeChunk');
const { Complaint } = require('../models/Complaint');
const { embedText, getGeminiConfig } = require('./geminiClient');

const STOP_WORDS = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'for', 'from',
    'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'should', 'tell',
    'that', 'the', 'this', 'to', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you'
]);

function tokenize(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function cosineSimilarity(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
        return 0;
    }
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        const a = vecA[i];
        const b = vecB[i];
        dot += a * b;
        normA += a * a;
        normB += b * b;
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function lexicalScore(queryTokens, chunkText, chunkTitle) {
    if (queryTokens.length === 0) return 0;
    const lowerTitle = chunkTitle.toLowerCase();
    const lowerBody = chunkText.toLowerCase();
    let hits = 0;

    for (const token of queryTokens) {
        if (lowerTitle.includes(token)) {
            hits += 2.0;
        } else if (lowerBody.includes(token)) {
            hits += 1.0;
        }
    }
    return Math.min(1, hits / (queryTokens.length * 1.6));
}

async function retrieveLiveComplaintContext(query, user) {
    const lower = query.toLowerCase();
    const pinMatch = query.match(/\b(\d{6})\b/);
    const codeMatch = query.match(/\b(ECO-\d+)\b/i);
    const records = [];
    let summaryText = '';

    if (codeMatch) {
        const code = codeMatch[1].toUpperCase();
        const c = await Complaint.findOne({ complaintCode: code });
        if (c) {
            records.push(c.toJSON());
            summaryText =
                `Complaint ${c.complaintCode}: Category="${c.category}", PIN="${c.pinCode}", Location="${c.locationName}", ` +
                `Status="${c.status}", MarkerColor="${c.markerColor}", Coordinates=(${c.coordinates.lat}, ${c.coordinates.lng}), ` +
                `AuthorityNotes="${c.authorityNotes || 'None'}".`;
        } else {
            summaryText = `No complaint record was found in MongoDB for ID ${code}.`;
        }
        return { hasLiveData: true, summaryText, records, pinCode: c?.pinCode || null, complaintCode: code };
    }

    if (pinMatch) {
        const pinCode = pinMatch[1];
        const complaints = await Complaint.find({ pinCode }).sort({ createdAt: -1 }).limit(8);
        const total = await Complaint.countDocuments({ pinCode });
        const pending = await Complaint.countDocuments({ pinCode, status: 'Pending' });
        const inProgress = await Complaint.countDocuments({
            pinCode,
            status: { $in: ['In Progress', 'Awaiting Verification'] }
        });
        const verified = await Complaint.countDocuments({ pinCode, status: 'Verified' });

        if (total === 0) {
            summaryText = `MongoDB shows 0 complaints currently registered for PIN code ${pinCode}.`;
        } else {
            const listStr = complaints
                .map((c) => `${c.complaintCode} (${c.category} at ${c.locationName} — ${c.status}, marker: ${c.markerColor})`)
                .join('; ');
            summaryText =
                `MongoDB live records for PIN ${pinCode}: Total=${total}, Pending(Red)=${pending}, ` +
                `InProgress/AwaitingVerification(Blue)=${inProgress}, Verified(Green)=${verified}. Recent: ${listStr}.`;
        }
        return {
            hasLiveData: true,
            summaryText,
            records: complaints.map((c) => c.toJSON()),
            pinCode
        };
    }

    if ((lower.includes('my complaint') || lower.includes('my report')) && user && user.phone) {
        const mine = await Complaint.find({ citizenPhone: user.phone }).sort({ createdAt: -1 }).limit(6);
        if (mine.length === 0) {
            summaryText = `Citizen ${user.phone} has 0 submitted complaints in MongoDB.`;
        } else {
            const listStr = mine
                .map((c) => `${c.complaintCode} (PIN ${c.pinCode}, ${c.category}, ${c.locationName} — ${c.status})`)
                .join('; ');
            summaryText = `Live complaints submitted by citizen ${user.name || user.phone}: ${listStr}.`;
        }
        return {
            hasLiveData: true,
            summaryText,
            records: mine.map((c) => c.toJSON())
        };
    }

    if (
        (lower.includes('complaint') || lower.includes('pending') || lower.includes('cleanliness') || lower.includes('dustbin')) &&
        (lower.includes('how many') || lower.includes('total') || lower.includes('count') || lower.includes('stats') || lower.includes('status'))
    ) {
        const [total, pending, inProgress, verified] = await Promise.all([
            Complaint.countDocuments({}),
            Complaint.countDocuments({ status: 'Pending' }),
            Complaint.countDocuments({ status: { $in: ['In Progress', 'Awaiting Verification'] } }),
            Complaint.countDocuments({ status: 'Verified' })
        ]);
        summaryText =
            `Global MongoDB complaint counts: Total=${total}, Pending(Red)=${pending}, ` +
            `InProgress/AwaitingVerification(Blue)=${inProgress}, Verified(Green)=${verified}.`;
        return { hasLiveData: true, summaryText, records: [] };
    }

    return { hasLiveData: false, summaryText: '', records: [] };
}

async function retrieveRelevantContext(query, user, topK = 4) {
    const chunks = await KnowledgeChunk.find({});
    const queryTokens = tokenize(query);
    const { configured } = getGeminiConfig();

    let queryEmbedding = null;
    let usedVectorSearch = false;

    if (configured && chunks.some((c) => Array.isArray(c.embedding) && c.embedding.length > 0)) {
        try {
            const embedded = await embedText(query, 'RETRIEVAL_QUERY');
            queryEmbedding = embedded.values;
            usedVectorSearch = true;
        } catch (_err) {
            queryEmbedding = null;
        }
    }

    const scored = chunks.map((chunk) => {
        const lex = lexicalScore(queryTokens, chunk.content, chunk.title);
        const vec =
            queryEmbedding && Array.isArray(chunk.embedding) && chunk.embedding.length === queryEmbedding.length
                ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
                : 0;

        // Hybrid score: 75% vector cosine + 25% lexical when vector available, else 100% lexical
        const score = usedVectorSearch ? vec * 0.75 + lex * 0.25 : lex;

        return {
            chunkId: chunk.chunkId,
            title: chunk.title,
            source: chunk.source,
            url: chunk.url,
            content: chunk.content,
            score: Number(score.toFixed(4)),
            vectorScore: Number(vec.toFixed(4)),
            lexicalScore: Number(lex.toFixed(4))
        };
    });

    scored.sort((a, b) => b.score - a.score);
    const topChunks = scored.filter((c) => c.score > 0.08).slice(0, topK);

    const liveContext = await retrieveLiveComplaintContext(query, user);

    return {
        chunks: topChunks,
        liveContext,
        usedVectorSearch
    };
}

module.exports = {
    retrieveRelevantContext,
    cosineSimilarity,
    tokenize
};
