// Google Gemini REST client for Embeddings + Grounded Generation

function getGeminiConfig() {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const generationModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const embeddingModel = (process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001').trim();
    return {
        apiKey,
        configured: Boolean(apiKey),
        generationModel,
        embeddingModel
    };
}

async function embedText(text, taskType = 'RETRIEVAL_DOCUMENT', title = undefined) {
    const { apiKey, embeddingModel } = getGeminiConfig();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured.');
    }

    const modelsToTry = [embeddingModel, 'text-embedding-004'].filter(
        (m, idx, arr) => m && arr.indexOf(m) === idx
    );

    let lastError = null;
    for (const model of modelsToTry) {
        const body = {
            model: `models/${model}`,
            content: {
                parts: [{ text: String(text || '').slice(0, 8000) }]
            },
            taskType
        };
        if (title && taskType === 'RETRIEVAL_DOCUMENT') {
            body.title = title;
        }

        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            }
        );

        if (response.ok) {
            const data = await response.json();
            const values = data?.embedding?.values;
            if (Array.isArray(values) && values.length > 0) {
                return { values, model };
            }
        } else {
            const errText = await response.text().catch(() => '');
            lastError = new Error(`Gemini embedding error (${response.status}): ${errText}`);
            // Only try fallback model on 404/400 model-not-found
            if (response.status !== 404 && response.status !== 400) {
                throw lastError;
            }
        }
    }

    throw lastError || new Error('Failed to generate Gemini embedding.');
}

async function generateGroundedReply({ systemInstruction, prompt, history = [] }) {
    const { apiKey, generationModel } = getGeminiConfig();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured.');
    }

    const contents = [
        ...(Array.isArray(history) ? history.slice(-6) : [])
            .filter((h) => h && h.text)
            .map((h) => ({
                role: h.role === 'user' ? 'user' : 'model',
                parts: [{ text: String(h.text) }]
            })),
        {
            role: 'user',
            parts: [{ text: prompt }]
        }
    ];

    const candidateModels = [
        generationModel,
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.8-flash'
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let lastError = null;

    for (const model of candidateModels) {
        try {
            const response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        system_instruction: {
                            parts: [{ text: systemInstruction }]
                        },
                        contents,
                        generationConfig: {
                            temperature: 0.35,
                            maxOutputTokens: 700
                        }
                    })
                }
            );

            if (!response.ok) {
                const errBody = await response.text().catch(() => '');
                lastError = new Error(`Gemini generation failed (${response.status}): ${errBody}`);
                if (response.status === 404) {
                    continue; // try next candidate model
                }
                throw lastError;
            }

            const data = await response.json();
            const reply = data?.candidates?.[0]?.content?.parts
                ?.map((p) => p.text || '')
                .join('')
                .trim();

            if (!reply) {
                throw new Error('Gemini returned an empty response.');
            }

            return {
                reply,
                model
            };
        } catch (err) {
            lastError = err;
            if (!String(err.message).includes('404')) {
                throw err;
            }
        }
    }

    throw lastError || new Error('All candidate generation models failed.');
}

module.exports = {
    getGeminiConfig,
    embedText,
    generateGroundedReply
};
