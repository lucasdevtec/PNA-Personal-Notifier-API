import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';

async function bootstrapWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: true,
  });

  app.enableShutdownHooks();

  const logger = new Logger('WorkerBootstrap');
  logger.log('Personal Notify Worker started');
}

bootstrapWorker().catch((error: unknown) => {
  const logger = new Logger('WorkerBootstrap');
  logger.error('Failed to start Personal Notify Worker', error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
