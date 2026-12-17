import { createServer } from 'node:http';
import app from './market.mjs';

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 8080);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw Error('PORT must be between 1 and 65535.');
}

const server = createServer(async (incoming, outgoing) => {
    const method = incoming.method;
    if (method !== 'GET' && method !== 'HEAD') {
        outgoing.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
    }
    try {
        const request = new Request(new URL(incoming.url, 'http://localhost'), { method });
        const response = await app.fetch(request);
        const body = method === 'HEAD' ? null : Buffer.from(await response.arrayBuffer());
        outgoing.writeHead(response.status, {
            ...Object.fromEntries(response.headers),
            'X-Content-Type-Options': 'nosniff'
        });
        outgoing.end(body);
    } catch (error) {
        console.error('Request failed:', error.message);
        if (!outgoing.headersSent) {
            outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        outgoing.end('요청을 처리하지 못했습니다.');
    }
});

server.listen(port, host, () => console.log(`Class Bank listening on port ${port}`));
