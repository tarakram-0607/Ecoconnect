const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const KnowledgeChunk = require('../models/KnowledgeChunk');
const { embedText, getGeminiConfig } = require('./geminiClient');

const ROOT_DIR = path.join(__dirname, '..', '..');

const PAGE_SOURCES = [
    { file: 'learn.html', title: 'EcoConnect Education & Recycling Guide' },
    { file: 'companies.html', title: 'Partnered Recycling Centers' },
    { file: 'report.html', title: 'Report Overflowing Dustbin & Plastic Waste' },
    { file: 'map.html', title: 'Community Cleanliness & PIN Code Map' },
    { file: 'products.html', title: 'Eco-Friendly Products Store' },
    { file: 'rewards.html', title: 'EcoConnect Rewards & Eco Coins' },
    { file: 'calculators.html', title: 'Plastic & Carbon Footprint Calculators' },
    { file: 'info.html', title: 'About EcoConnect & Contact' }
];

const CURATED_DOCUMENTS = [
    {
        id: 'guide-segregation',
        title: 'Waste Segregation Color-Code Rules',
        source: 'ecoconnect-segregation-guide',
        url: 'learn.html',
        content:
            'Waste Segregation Color Code: Green Bin is for Wet and Organic Waste (vegetable peels, fruit scraps, leftover food, tea leaves, coffee grounds, dry leaves). ' +
            'Blue Bin is for Dry and Recyclable Waste (clean plastic bottles, paper, flattened cardboard, newspapers, glass bottles/jars, aluminum and tin cans). ' +
            'Red Bin is for Hazardous Waste (batteries, e-waste, chargers, CFL/LED bulbs, expired medicines, syringes, paint cans, chemicals).'
    },
    {
        id: 'guide-plastics',
        title: 'Plastic Resin Codes 1 to 7 Recycling Guide',
        source: 'ecoconnect-plastics-guide',
        url: 'learn.html',
        content:
            'Plastic Resin Codes: Type 1 PET (water and soda bottles) is highly recyclable in the Blue Bin after rinsing and crushing. ' +
            'Type 2 HDPE (milk jugs, shampoo and detergent bottles) is highly recyclable in the Blue Bin. ' +
            'Type 3 PVC (pipes, vinyl, wire insulation, blister packs) is rarely recyclable and must not mix with PET/HDPE. ' +
            'Type 4 LDPE (shopping bags, bread bags, squeezable bottles) is recyclable at specialized film drop-off hubs like GreenRecycle Hub. ' +
            'Type 5 PP (yogurt cups, food containers, bottle caps, straws) is recyclable when washed clean. ' +
            'Type 6 PS (polystyrene, styrofoam, thermocol, disposable plates/cups) is hard to recycle and should be avoided. ' +
            'Type 7 Other / Multi-layer plastic (chips packets, wrappers) requires specialized dry collection or EcoBricks.'
    },
    {
        id: 'guide-special-items',
        title: 'Special Waste Disposal: Pizza Boxes, Batteries, Glass, Medical',
        source: 'ecoconnect-special-waste',
        url: 'learn.html',
        content:
            'Pizza Boxes: Tear off the clean cardboard lid and put it in the Blue Bin; put the greasy or cheese-stained bottom in compost or organic wet waste. ' +
            'Batteries and E-Waste: Never throw batteries, phones, cables, or bulbs into regular dustbins because they leach toxic heavy metals; drop them at EcoDispose Tech or Red Hazardous Bins. ' +
            'Glass and Metal: Rinse glass jars and metal cans before placing in the Blue Bin; wrap broken glass in newspaper and label it safely. ' +
            'Medical and Sanitary Waste: Return expired medicines to take-back programs or Red Hazardous Bins; wrap diapers and sanitary items separately in paper.'
    },
    {
        id: 'guide-pin-map',
        title: 'Dynamic PIN Code Bin Cleaning Map & Verification Workflow',
        source: 'ecoconnect-pin-map-guide',
        url: 'map.html',
        content:
            'EcoConnect PIN Code Bin Cleaning Map Workflow: Citizens submit complaints on report.html by selecting a category (Overflowing Dustbin, Plastic Waste Accumulation, Damaged Dustbin, Illegal Dumping), ' +
            'entering a 6-digit PIN code, attaching a photo, and providing coordinates via GPS or clicking directly on the interactive map. ' +
            'Markers appear automatically on map.html in three colors: Red for Pending Cleaning, Blue for Cleaning In Progress or Cleaned Awaiting Verification, and Green for Completed and Citizen Verified. ' +
            'Municipal authorities update statuses in admin-reports.html (turning Red markers Blue), and the reporting citizen verifies completion on report.html or the map popup to turn the marker Green. ' +
            'Users can filter the map by 6-digit PIN code, complaint category, and cleaning status.'
    },
    {
        id: 'guide-centers',
        title: 'EcoConnect Partnered Recycling Hubs',
        source: 'ecoconnect-centers-guide',
        url: 'companies.html',
        content:
            'Partnered Recycling Centers: GreenRecycle Hub (Sector 14, Main Road, +91 9876543210) accepts Plastic and Paper. ' +
            'EcoDispose Tech (Industrial Area Phase 2, +91 8765432109) accepts E-Waste and Metal. ' +
            'PurePlastic Solutions (City Center Square, +91 7654321098) accepts PET and HDPE plastics.'
    }
];

function stripHtmlToText(html) {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function splitIntoChunks(text, maxChars = 600, overlap = 100) {
    if (!text) return [];
    if (text.length <= maxChars) return [text];

    const chunks = [];
    let start = 0;
    while (start < text.length) {
        let end = Math.min(start + maxChars, text.length);
        if (end < text.length) {
            const lastPeriod = text.lastIndexOf('. ', end);
            if (lastPeriod > start + 250) {
                end = lastPeriod + 1;
            }
        }
        const slice = text.slice(start, end).trim();
        if (slice) chunks.push(slice);
        if (end >= text.length) break;
        start = Math.max(0, end - overlap);
    }
    return chunks;
}

function collectKnowledgeDocuments() {
    const docs = [...CURATED_DOCUMENTS];

    for (const page of PAGE_SOURCES) {
        const filePath = path.join(ROOT_DIR, page.file);
        if (!fs.existsSync(filePath)) continue;
        const rawHtml = fs.readFileSync(filePath, 'utf8');
        const mainMatch = rawHtml.match(/<main[\s\S]*?<\/main>/i);
        const extracted = stripHtmlToText(mainMatch ? mainMatch[0] : rawHtml);
        if (extracted.length > 40) {
            docs.push({
                id: `page-${page.file.replace(/\W+/g, '-')}`,
                title: page.title,
                source: page.file,
                url: page.file,
                content: extracted
            });
        }
    }

    return docs;
}

function hashText(text) {
    return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

async function ingestKnowledgeBase({ generateEmbeddings = true } = {}) {
    const docs = collectKnowledgeDocuments();
    const { configured, embeddingModel } = getGeminiConfig();
    const activeChunkIds = [];
    let upserted = 0;
    let embedded = 0;
    let embedErrors = 0;

    for (const doc of docs) {
        const pieces = splitIntoChunks(doc.content);
        for (let i = 0; i < pieces.length; i++) {
            const content = pieces[i];
            const chunkId = `${doc.id}-chunk-${i}`;
            const contentHash = hashText(`${doc.title}|${content}`);
            activeChunkIds.push(chunkId);

            const existing = await KnowledgeChunk.findOne({ chunkId });
            const needsContentUpdate = !existing || existing.contentHash !== contentHash;
            const needsEmbedding =
                generateEmbeddings &&
                configured &&
                (!existing ||
                    needsContentUpdate ||
                    !Array.isArray(existing.embedding) ||
                    existing.embedding.length === 0 ||
                    existing.embeddingModel !== embeddingModel);

            let embedding = existing?.embedding || [];
            let usedModel = existing?.embeddingModel || '';

            if (needsEmbedding) {
                try {
                    const res = await embedText(`${doc.title}\n${content}`, 'RETRIEVAL_DOCUMENT', doc.title);
                    embedding = res.values;
                    usedModel = res.model;
                    embedded++;
                } catch (_err) {
                    embedErrors++;
                }
            }

            if (needsContentUpdate || (embedding.length > 0 && usedModel !== existing?.embeddingModel)) {
                await KnowledgeChunk.findOneAndUpdate(
                    { chunkId },
                    {
                        chunkId,
                        title: doc.title,
                        source: doc.source,
                        url: doc.url,
                        content,
                        contentHash,
                        embedding,
                        embeddingModel: usedModel
                    },
                    { upsert: true, returnDocument: 'after' }
                );
                upserted++;
            }
        }
    }

    // Remove stale chunks no longer in source documents
    await KnowledgeChunk.deleteMany({ chunkId: { $nin: activeChunkIds } });

    const totalChunks = await KnowledgeChunk.countDocuments({});
    const embeddedChunks = await KnowledgeChunk.countDocuments({ 'embedding.0': { $exists: true } });

    return {
        totalChunks,
        embeddedChunks,
        upserted,
        embedded,
        embedErrors,
        geminiConfigured: configured
    };
}

module.exports = {
    ingestKnowledgeBase,
    collectKnowledgeDocuments,
    splitIntoChunks
};
