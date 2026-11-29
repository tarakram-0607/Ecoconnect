// Server-Sent Events (SSE) hub for real-time complaint & map updates
const clients = new Set();

function addSseClient(res) {
    clients.add(res);
    res.on('close', () => {
        clients.delete(res);
    });
}

function broadcastEvent(eventName, payload) {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of clients) {
        try {
            client.write(data);
        } catch (err) {
            clients.delete(client);
        }
    }
}

module.exports = {
    addSseClient,
    broadcastEvent
};
