import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  const originalFetch = global.fetch;
  const originalNodeEnv = process.env.NODE_ENV;

  const createConfig = (values: Record<string, string | undefined>) =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.NODE_ENV = originalNodeEnv;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('delivers OTP via Twilio REST API when Twilio credentials are configured', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 201 });
    const service = new SmsService(
      createConfig({
        NODE_ENV: 'production',
        TWILIO_ACCOUNT_SID: 'AC123',
        TWILIO_AUTH_TOKEN: 'auth-tok',
        TWILIO_FROM_NUMBER: '+15550000001',
      }),
    );

    expect(service.isConfigured()).toBe(true);
    await service.sendOtp('+15551234567', '654321');

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json',
    );
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('AC123:auth-tok').toString('base64')}`,
    );
    expect(init.body).toContain('To=%2B15551234567');
    expect(init.body).toContain('From=%2B15550000001');
    expect(init.body).toContain('654321');
  });

  it('throws on non-2xx Twilio response without exposing credentials or OTP', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 502 });
    const service = new SmsService(
      createConfig({
        NODE_ENV: 'production',
        TWILIO_ACCOUNT_SID: 'AC123',
        TWILIO_AUTH_TOKEN: 'super-secret-token',
        TWILIO_FROM_NUMBER: '+15550000001',
      }),
    );

    await expect(service.sendOtp('+15551234567', '987654')).rejects.toThrow(
      'Twilio SMS delivery failed with status 502',
    );
  });

  it('delivers OTP via SMS_WEBHOOK_URL when configured', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200 });
    const service = new SmsService(
      createConfig({
        NODE_ENV: 'production',
        SMS_WEBHOOK_URL: 'https://sms.internal/send',
        SMS_WEBHOOK_API_KEY: 'hook-key',
      }),
    );

    expect(service.isConfigured()).toBe(true);
    await service.sendOtp('+15551234567', '112233');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://sms.internal/send',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer hook-key',
        },
      }),
    );
  });

  it('throws on non-2xx webhook response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });
    const service = new SmsService(
      createConfig({
        NODE_ENV: 'production',
        SMS_WEBHOOK_URL: 'https://sms.internal/send',
        SMS_WEBHOOK_API_KEY: 'hook-key',
      }),
    );

    await expect(service.sendOtp('+15551234567', '112233')).rejects.toThrow(
      'SMS webhook delivery failed with status 500',
    );
  });

  it('fails fast on incomplete Twilio configuration', () => {
    expect(
      () =>
        new SmsService(
          createConfig({
            NODE_ENV: 'production',
            TWILIO_ACCOUNT_SID: 'AC123',
            TWILIO_AUTH_TOKEN: 'auth-tok',
          }),
        ),
    ).toThrow(
      'Incomplete Twilio SMS configuration: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER must all be configured together',
    );
  });

  it('rejects non-HTTPS SMS webhook URL in production', () => {
    expect(
      () =>
        new SmsService(
          createConfig({
            NODE_ENV: 'production',
            SMS_WEBHOOK_URL: 'http://sms.internal/send',
            SMS_WEBHOOK_API_KEY: 'hook-key',
          }),
        ),
    ).toThrow('SMS_WEBHOOK_URL must use HTTPS in production');
  });

  it('rejects missing SMS_WEBHOOK_API_KEY in production', () => {
    expect(
      () =>
        new SmsService(
          createConfig({
            NODE_ENV: 'production',
            SMS_WEBHOOK_URL: 'https://sms.internal/send',
          }),
        ),
    ).toThrow(
      'SMS_WEBHOOK_API_KEY must be configured for production SMS webhooks',
    );
  });

  it('rejects invalid SMS_WEBHOOK_URL', () => {
    expect(
      () =>
        new SmsService(
          createConfig({
            NODE_ENV: 'production',
            SMS_WEBHOOK_URL: 'not-a-valid-url',
            SMS_WEBHOOK_API_KEY: 'hook-key',
          }),
        ),
    ).toThrow('SMS_WEBHOOK_URL must be a valid URL');
  });

  it('fails closed in production when no SMS provider is configured', async () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const service = new SmsService(createConfig({ NODE_ENV: 'production' }));
    service.onModuleInit();

    expect(service.isConfigured()).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    await expect(service.sendOtp('+15551234567', '123456')).rejects.toThrow(
      'SMS delivery provider is not configured',
    );
  });

  it('skips delivery in development without logging the OTP', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const service = new SmsService(createConfig({ NODE_ENV: 'development' }));
    service.onModuleInit();

    await service.sendOtp('+15551234567', '778899');

    expect(global.fetch).not.toHaveBeenCalled();
    const allLogs = [
      ...warnSpy.mock.calls.flat(),
      ...logSpy.mock.calls.flat(),
    ].join(' ');
    expect(allLogs).not.toContain('778899');
  });

  it('is a silent no-op in test mode when unconfigured', async () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const service = new SmsService(createConfig({ NODE_ENV: 'test' }));
    service.onModuleInit();

    await service.sendOtp('+15551234567', '445566');

    expect(global.fetch).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
