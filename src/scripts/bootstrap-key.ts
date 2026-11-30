import { PrismaClient } from '@prisma/client';
import { generateApiKey } from '../auth/api-key.crypto.js';
import { loadEnv } from '../config/env.js';

function getArg(flag: string, fallback: string): string {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  return fallback;
}

async function main(): Promise<void> {
  const env = loadEnv();
  const appName = getArg('--app', 'homelab');
  const keyName = getArg('--key-name', 'default');

  const prisma = new PrismaClient();
  await prisma.$connect();

  try {
    const application = await prisma.application.upsert({
      where: { name: appName },
      update: {},
      create: {
        name: appName,
        description: `Bootstrapped application (${appName})`,
        rateLimitPerMinute: env.DEFAULT_RATE_LIMIT_PER_MINUTE,
      },
    });

    const generated = generateApiKey(env.API_KEY_PEPPER);

    const apiKey = await prisma.apiKey.create({
      data: {
        applicationId: application.id,
        name: keyName,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
      },
    });

    process.stdout.write(
      JSON.stringify(
        {
          applicationId: application.id,
          applicationName: application.name,
          keyId: apiKey.id,
          keyName: apiKey.name,
          keyPrefix: apiKey.keyPrefix,
          apiKey: generated.rawKey,
          warning: 'Store this API key securely now. It will not be shown again.',
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Bootstrap failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
