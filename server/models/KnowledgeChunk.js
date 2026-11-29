const mongoose = require('mongoose');

const knowledgeChunkSchema = new mongoose.Schema(
    {
        chunkId: {
            type: String,
            required: true,
            unique: true,
            index: true
        },
        title: {
            type: String,
            required: true,
            trim: true
        },
        source: {
            type: String,
            required: true,
            trim: true,
            index: true
        },
        url: {
            type: String,
            required: true,
            trim: true
        },
        content: {
            type: String,
            required: true
        },
        contentHash: {
            type: String,
            required: true
        },
        embedding: {
            type: [Number],
            default: []
        },
        embeddingModel: {
            type: String,
            default: ''
        }
    },
    {
        timestamps: true
    }
);

const KnowledgeChunk = mongoose.model('KnowledgeChunk', knowledgeChunkSchema);

module.exports = KnowledgeChunk;
