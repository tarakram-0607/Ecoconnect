const mongoose = require('mongoose');

let memoryServer = null;

async function connectDB() {
    const configuredUri = process.env.MONGODB_URI;
    const defaultLocalUri = 'mongodb://127.0.0.1:27017/ecoconnect';
    const allowMemoryFallback = process.env.ALLOW_IN_MEMORY_MONGO !== 'false';

    if (process.env.USE_MEMORY_MONGO === 'true') {
        return startMemoryMongo();
    }

    const targetUri = configuredUri || defaultLocalUri;
    try {
        await mongoose.connect(targetUri, {
            serverSelectionTimeoutMS: configuredUri ? 5000 : 2000
        });
        console.log(`[DB] Connected to MongoDB: ${targetUri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@')}`);
        return { mode: 'external', uri: targetUri };
    } catch (err) {
        if (!allowMemoryFallback) {
            throw err;
        }
        console.warn(`[DB] Could not connect to ${targetUri} (${err.message}). Starting local MongoDB instance via mongodb-memory-server...`);
        return startMemoryMongo();
    }
}

async function startMemoryMongo() {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({
        instance: {
            dbName: 'ecoconnect'
        }
    });
    const uri = memoryServer.getUri();
    await mongoose.connect(uri);
    console.log(`[DB] Connected to local MongoDB (mongodb-memory-server): ${uri}`);
    return { mode: 'memory-server', uri };
}

async function disconnectDB() {
    await mongoose.disconnect();
    if (memoryServer) {
        await memoryServer.stop();
        memoryServer = null;
    }
}

module.exports = {
    connectDB,
    disconnectDB
};
