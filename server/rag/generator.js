const { getGeminiConfig, generateGroundedReply } = require('./geminiClient');
const { retrieveRelevantContext } = require('./retriever');

function formatSourcesForResponse(chunks, liveContext) {
    const seen = new Set();
    const sources = [];

    if (liveContext && liveContext.hasLiveData) {
        sources.push({
            title: 'Live MongoDB Complaints',
            url: liveContext.pinCode
                ? `map.html?pinCode=${encodeURIComponent(liveContext.pinCode)}`
                : 'map.html',
            score: 1.0
        });
        seen.add('Live MongoDB Complaints');
    }

    for (const c of chunks) {
        const key = `${c.title}|${c.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
        sources.push({
            title: c.title,
            url: c.url,
            score: c.score
        });
    }

    return sources;
}

function buildFallbackRagAnswer(query, retrieval) {
    const { chunks, liveContext } = retrieval;
    const parts = [];

    if (liveContext && liveContext.hasLiveData) {
        parts.push(`**Live Database Status:**\n${liveContext.summaryText}`);
        if (liveContext.pinCode) {
            parts.push(`[Open PIN ${liveContext.pinCode} on Cleanliness Map](map.html?pinCode=${liveContext.pinCode})`);
        }
    }

    if (chunks.length > 0) {
        const top = chunks[0];
        parts.push(`**From ${top.title}:**\n${top.content}`);
        if (chunks.length > 1) {
            parts.push(`**Related:** ${chunks[1].content.slice(0, 220)}${chunks[1].content.length > 220 ? '...' : ''}`);
        }
        parts.push(`See [${top.title}](${top.url}).`);
    } else if (!liveContext?.hasLiveData) {
        parts.push(
            `I searched the EcoConnect knowledge base for "${query.trim()}" and didn't find an exact local document match. ` +
            `Set \`GEMINI_API_KEY\` in your \`.env\` file so Gemini can generate full answers using EcoConnect RAG embeddings.`
        );
    }

    return parts.join('\n\n');
}

async function answerWithRag({ message, history = [], user = null }) {
    const retrieval = await retrieveRelevantContext(message, user, 4);
    const { chunks, liveContext, usedVectorSearch } = retrieval;
    const sources = formatSourcesForResponse(chunks, liveContext);
    const { configured, generationModel } = getGeminiConfig();

    if (configured) {
        const contextBlocks = [];

        if (liveContext && liveContext.hasLiveData) {
            contextBlocks.push(`[Live MongoDB Complaint Data]\n${liveContext.summaryText}`);
        }

        chunks.forEach((c, idx) => {
            contextBlocks.push(
                `[Source ${idx + 1}: ${c.title} (${c.url}) | relevance=${c.score}]\n${c.content}`
            );
        });

        const systemInstruction =
            `You are EcoBot, the official AI RAG assistant for EcoConnect (a smart waste management, plastic recycling, and PIN-code bin cleaning map platform). ` +
            `Use the retrieved EcoConnect context and live MongoDB complaint records below to answer the user accurately and concisely. ` +
            `When referencing EcoConnect pages, use markdown links like [Report Issue](report.html), [Cleanliness Map](map.html), [Learn & Guide](learn.html), or [Recycling Centers](companies.html). ` +
            `For general recycling or waste sustainability questions beyond the snippets, answer helpfully and accurately without inventing fake EcoConnect complaint IDs or fake database stats.`;

        const augmentedPrompt =
            contextBlocks.length > 0
                ? `Retrieved Context:\n${contextBlocks.join('\n\n')}\n\nUser Question: ${message}`
                : `User Question: ${message}`;

        try {
            const generated = await generateGroundedReply({
                systemInstruction,
                prompt: augmentedPrompt,
                history
            });

            return {
                reply: generated.reply,
                sources,
                mode: usedVectorSearch ? 'gemini-vector-rag' : 'gemini-hybrid-rag',
                model: generated.model,
                retrievedCount: chunks.length,
                needsApiKey: false
            };
        } catch (err) {
            console.warn('[RAG] Gemini call failed, returning retrieved context fallback:', err.message);
            return {
                reply: buildFallbackRagAnswer(message, retrieval),
                sources,
                mode: 'rag-retrieval-fallback',
                model: generationModel,
                retrievedCount: chunks.length,
                warning: err.message
            };
        }
    }

    return {
        reply: buildFallbackRagAnswer(message, retrieval),
        sources,
        mode: 'rag-retrieval-only',
        model: null,
        retrievedCount: chunks.length,
        needsApiKey: true
    };
}

module.exports = {
    answerWithRag
};
