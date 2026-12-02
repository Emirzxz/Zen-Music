const path = require('path');
const express = require('express');
const { createApiRouter } = require('./apiRouter.cjs');

const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');

app.use('/api/musicmu', createApiRouter());

const distDir = path.resolve(__dirname, '..', 'dist');
app.use(express.static(distDir, { maxAge: '1h', index: false }));

app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`[Zen-Music] Server listening on http://${HOST}:${PORT}`);
});
