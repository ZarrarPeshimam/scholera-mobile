import { createApp } from './app.js';
import { config } from './config.js';

const app = createApp();

app.listen(config.port, '0.0.0.0', () => {
  const { failure, studentDetail } = config;
  const mode = failure.highFailureMode ? 'HIGH failure mode' : 'normal mode';

  console.log(`Scholera API listening on http://localhost:${config.port}`);
  console.log(`  Failure simulation: ${Math.round(failure.rate * 100)}% of /api requests (${mode})`);
  console.log(`  GET /api/students/:id latency: ~${studentDetail.delayMs}ms`);
});
