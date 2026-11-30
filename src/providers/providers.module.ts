import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { EvolutionProvider } from './evolution/evolution.provider.js';
import { MESSAGING_PROVIDER, type MessagingProvider } from './messaging-provider.interface.js';

@Global()
@Module({
  providers: [
    EvolutionProvider,
    {
      provide: MESSAGING_PROVIDER,
      inject: [APP_CONFIG, EvolutionProvider],
      useFactory: (config: AppEnv, evolutionProvider: EvolutionProvider): MessagingProvider => {
        switch (config.MESSAGING_PROVIDER) {
          case 'evolution':
            return evolutionProvider;
          default:
            throw new Error(`Unsupported messaging provider: ${String(config.MESSAGING_PROVIDER)}`);
        }
      },
    },
  ],
  exports: [MESSAGING_PROVIDER],
})
export class ProvidersModule {}
