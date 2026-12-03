import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { maskPhone } from './phone.util';

type SmsProvider = 'twilio' | 'webhook' | 'none';

interface SmsDeliveryConfig {
  provider: SmsProvider;
  isProduction: boolean;
  isTest: boolean;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioFromNumber?: string;
  webhookUrl?: string;
  webhookApiKey?: string;
}

const SMS_TIMEOUT_MS = 5000;

/**
 * Production SMS delivery service supporting Twilio REST API and generic HTTP
 * SMS webhooks. Fails closed outside development/test when unconfigured,
 * rejects partial Twilio configs and insecure production webhooks, and never
 * logs OTP codes or provider secrets.
 */
@Injectable()
export class SmsService implements OnModuleInit {
  private readonly logger = new Logger(SmsService.name);
  private readonly config: SmsDeliveryConfig;

  constructor(private readonly configService: ConfigService) {
    this.config = this.resolveConfig();
  }

  onModuleInit(): void {
    if (this.config.provider === 'none') {
      if (this.config.isProduction) {
        this.logger.error(
          'No SMS provider configured (TWILIO_* or SMS_WEBHOOK_URL); OTP delivery will fail closed in production',
        );
      } else if (!this.config.isTest) {
        this.logger.warn(
          'No SMS provider configured; OTP SMS delivery is disabled in non-production mode',
        );
      }
      return;
    }

    this.logger.log(`SMS delivery initialized with provider=${this.config.provider}`);
  }

  isConfigured(): boolean {
    return this.config.provider !== 'none';
  }

  async sendOtp(phone: string, otp: string): Promise<void> {
    const message = `Your NoctOwl verification code is ${otp}. It expires in 5 minutes.`;

    if (this.config.provider === 'twilio') {
      await this.sendViaTwilio(phone, message);
      return;
    }

    if (this.config.provider === 'webhook') {
      await this.sendViaWebhook(phone, message);
      return;
    }

    if (this.config.isTest) {
      return;
    }

    if (!this.config.isProduction) {
      this.logger.warn(
        `Skipping SMS delivery for ${maskPhone(phone)} because no SMS provider is configured`,
      );
      return;
    }

    throw new Error('SMS delivery provider is not configured');
  }

  private async sendViaTwilio(to: string, body: string): Promise<void> {
    const { twilioAccountSid, twilioAuthToken, twilioFromNumber } = this.config;
    if (!twilioAccountSid || !twilioAuthToken || !twilioFromNumber) {
      throw new Error('Twilio SMS configuration is incomplete');
    }

    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioAccountSid)}/Messages.json`;
    const authHeader = Buffer.from(
      `${twilioAccountSid}:${twilioAuthToken}`,
      'utf8',
    ).toString('base64');
    const form = new URLSearchParams({
      To: to,
      From: twilioFromNumber,
      Body: body,
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Twilio SMS delivery failed with status ${response.status}`);
    }
  }

  private async sendViaWebhook(to: string, message: string): Promise<void> {
    const { webhookUrl, webhookApiKey } = this.config;
    if (!webhookUrl) {
      throw new Error('SMS webhook URL is not configured');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (webhookApiKey) {
      headers.Authorization = `Bearer ${webhookApiKey}`;
    }

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`SMS webhook delivery failed with status ${response.status}`);
    }
  }

  private resolveConfig(): SmsDeliveryConfig {
    const rawEnv =
      this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? '';
    const env = rawEnv.trim().toLowerCase();
    const isTest = env === 'test';
    const isProduction = env === 'production' || (env !== 'development' && !isTest);

    const twilioAccountSid = this.readTrimmed('TWILIO_ACCOUNT_SID');
    const twilioAuthToken = this.readTrimmed('TWILIO_AUTH_TOKEN');
    const twilioFromNumber = this.readTrimmed('TWILIO_FROM_NUMBER');
    const twilioPresentCount = [
      twilioAccountSid,
      twilioAuthToken,
      twilioFromNumber,
    ].filter(Boolean).length;

    if (twilioPresentCount > 0 && twilioPresentCount < 3) {
      throw new Error(
        'Incomplete Twilio SMS configuration: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER must all be configured together',
      );
    }

    if (twilioPresentCount === 3) {
      return {
        provider: 'twilio',
        isProduction,
        isTest,
        twilioAccountSid,
        twilioAuthToken,
        twilioFromNumber,
      };
    }

    const webhookUrl = this.readTrimmed('SMS_WEBHOOK_URL');
    const webhookApiKey = this.readTrimmed('SMS_WEBHOOK_API_KEY');

    if (webhookUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(webhookUrl);
      } catch {
        throw new Error('SMS_WEBHOOK_URL must be a valid URL');
      }

      if (isProduction) {
        if (parsedUrl.protocol !== 'https:') {
          throw new Error('SMS_WEBHOOK_URL must use HTTPS in production');
        }
        if (!webhookApiKey) {
          throw new Error(
            'SMS_WEBHOOK_API_KEY must be configured for production SMS webhooks',
          );
        }
      }

      return {
        provider: 'webhook',
        isProduction,
        isTest,
        webhookUrl,
        webhookApiKey,
      };
    }

    return {
      provider: 'none',
      isProduction,
      isTest,
    };
  }

  private readTrimmed(key: string): string | undefined {
    const value = this.configService.get<string>(key);
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  }
}
