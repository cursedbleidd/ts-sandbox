import { createServer } from 'http';
import express from 'express';
import { Registry, collectDefaultMetrics, Gauge, Histogram } from 'prom-client';

// Создание http сервиса
const PORT = 8080;
const app = express();
const server = createServer(app);

// Настройка prom
const metrics = new Registry();
collectDefaultMetrics({ register: metrics });

const activeJobsGauge = new Gauge({
  name: 'app_active_jobs',
  help: 'Number of currently active jobs',
  registers: [metrics],
});

const jobDurationHistogram = new Histogram({
  name: 'app_job_duration_seconds',
  help: 'Duration of job execution in seconds',
  buckets: [5, 10, 15, 20],
  registers: [metrics],
});

// Состояние сервиса
let isShuttingDown = false;
let activeJobs = 0;

function incActiveJobsCount() {
  activeJobs++;
  activeJobsGauge.set(activeJobs);
}
function decActiveJobsCount() {
  activeJobs--;
  activeJobsGauge.set(activeJobs);
}

// Симуляция тяжелой работы
async function simulateJob(jobId: number): Promise<string> {
  const jobTimer = jobDurationHistogram.startTimer();
  const delay = 3000 + Math.random() * 15000;
  console.log(`[JOB ${jobId}] Started (takes ~${delay.toFixed(0)} ms)`);
  await new Promise(resolve => setTimeout(resolve, delay));
  console.log(`[JOB ${jobId}] Finished`);
  jobTimer();
  return `Job ${jobId} completed at ${new Date().toISOString()}`;
}

// midlleware
app.use((req, res, next) => {
  const now = new Date().toISOString();
  const addr = req.ip || req.socket.remoteAddress;
  console.log(`[${now}] ${req.method} ${req.url} from ${addr}`);
  if (isShuttingDown) {
    return res.status(503).send('Server is shutting down, no new jobs accepted.\n');
  }
  else
  {
    next();
  }
});

// Дефолтный эндпойнт
app.get('/', (_, res) => {
  res.status(200).type('text/plain').send('OK\n');
});

// Эндпойнт для prom
app.get('/metrics', async (_, res) => {
  try {
    res.status(200).contentType(metrics.contentType).send(await metrics.metrics());
  } catch (error) {
    console.error('Error serving metrics:', error);
    res.status(500).send('Error exporting metrics');
  }
});

// Эндпойнт для создания работ
app.get('/job', async (req, res) => {
  //if (isShuttingDown) {
  //  return res.status(503).send('Server is shutting down, no new jobs accepted.\n');
  //}

  const jobId = Date.now() + Math.random();

  incActiveJobsCount();
  try {
    const result = await simulateJob(jobId);
    res.status(200).type('text/plain').send(result + '\n');
  } catch (err) {
    console.error(`[JOB ${jobId}] Failed:`, err);
    res.status(500).send('Job failed.\n');
  } finally {
    decActiveJobsCount();
  }
});

// Регистрация обработчика SIGTERM
process.on('SIGTERM', async () => {
  console.log('[INFO] Received SIGTERM. Rejecting new jobs...');
  isShuttingDown = true;

  // Ожидание завершения задач
  while (activeJobs > 0) {
    console.log(`[INFO] Waiting for ${activeJobs} active job(s) to finish...`);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  console.log('[INFO] All jobs done. Closing server...');
  server.close(() => {
    console.log('[INFO] Server closed. Exiting.');
    process.exit(0);
  });
});

server.listen(PORT, () => {
  console.log(`[INFO] Started on port ${PORT}. PID: ${process.pid}`);
});
