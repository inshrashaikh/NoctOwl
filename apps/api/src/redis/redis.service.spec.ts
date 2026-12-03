import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import { RedisService } from './redis.service';

const mockClients: Array<EventEmitter & { status: string; quit: jest.Mock }> = [];

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation((options: Record<string, unknown>) => {
    const emitter = new EventEmitter() as EventEmitter & {
      status: string;
      quit: jest.Mock;
      options: Record<string, unknown>;
    };
    emitter.status = 'ready';
    emitter.quit = jest.fn().mockResolvedValue('OK');
    emitter.options = options;
    mockClients.push(emitter);
    return emitter;
  });
});

describe('RedisService', () => {
  beforeEach(() => {
    mockClients.length = 0;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('attaches an error listener so background Redis errors do not crash the process', () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'REDIS_HOST') return 'redis';
        if (key === 'REDIS_PORT') return '6379';
        if (key === 'REDIS_PASSWORD') return 's3cr3t#%';
        return undefined;
      }),
    } as unknown as ConfigService;

    const service = new RedisService(configService);
    expect(mockClients).toHaveLength(1);
    const client = mockClients[0];
    expect(client.listenerCount('error')).toBeGreaterThanOrEqual(1);

    expect(() =>
      client.emit('error', new Error('NOAUTH Authentication required')),
    ).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(
      'Redis client error: NOAUTH Authentication required',
    );
    expect(service).toBeDefined();
  });
});
