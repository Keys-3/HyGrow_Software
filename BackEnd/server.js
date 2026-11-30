import 'dotenv/config';
import { createApp } from './app.js';
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
const server = createApp().listen(port, error => {
  if (error) {
    console.error(`HyGrow backend could not listen on port ${port}: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(`HyGrow backend listening on port ${port}`);
});
server.requestTimeout = 60000;
server.headersTimeout = 15000;
